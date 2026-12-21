"""Queue, scan and merge bounded Mapillary revisits of an indexed world."""
import argparse
from collections import Counter
from fractions import Fraction
import logging
import os
from pathlib import Path
import tempfile

import regional_adaptive_campaign as series
import regional_adaptive_gaps as gaps
import regional_adaptive_diagnostics as diagnostics
import regional_adaptive_comparison as comparison
import regional_adaptive_controls as controls
import regional_adaptive_partners as partners
import regional_adaptive_recovery as recovery
import regional_adaptive_resampling as resampling
import regional_adaptive_views as views
import regional_archive
import regional_campaign as campaign
import regional_facades
import regional_fronts
import regional_mapillary as survey
import regional_revisit as revisit
import regional_revisit_audit as audit
from regional_world import digest, encoded, read, require


def opportunity(row, last, fronts):
    """Rank within a pass using prior yield and the share still open to measurement."""
    missing = row.get("missing", row["targets"])
    added = last.get("newSegments", 0)
    if added and missing:
        signal = "productive"
    elif last.get("confirmedColors") or last.get("selected") or "selected" not in last:
        signal = "other"
    else:
        signal = "no-selection"
    return {"signal": signal, "previousNew": added, "previousSelected": last.get("selected"),
            "open": missing, "fronts": fronts}


def rank(row, passes, search):
    sid = row["id"]
    boost = search[sid].get("expedite", False)
    evidence = row["opportunity"]
    gap = Fraction(evidence["open"], evidence["fronts"])
    score = min(evidence["previousNew"], evidence["open"]) * gap
    # Expedite once at most. Preserve a turn for cut-off inventories and unseen areas.
    return (passes[sid]-boost, not boost, not row["refine"], not row["empty"],
            evidence["signal"] == "no-selection", -score, -evidence["open"], -row["targets"], sid)


def queue(index, prior, tiles, revision, limit, pages, ai_frames, control_limit=0, partner_limit=0):
    require(type(partner_limit) is int and 0 <= partner_limit <= 8, "Invalid partner budget")
    require(type(control_limit) is int and 0 <= control_limit <= 48, "Invalid control budget")
    require(1 <= pages <= 128 and (ai_frames == 0 or 2 <= ai_frames <= min(24, limit)), "Invalid search budget")
    before, source, targets, _ = revisit.plan(index, prior, tiles, revision, limit, 0, 1, include_limited=limit >= 3)
    checks = recovery.validated_checks(prior)
    clipped = sorted(w["wallId"] for w in prior["walls"] if w["wallId"] in checks
                     and recovery.clipping_hides_drift(w, checks[w["wallId"]]))
    history = {r["tile"]: r for r in prior["tiles"]}
    passes = {sid: history[sid].get("adaptivePass", 0) for sid in history}
    rows = list(source["owners"])
    measured = {w["wallId"] for w in prior["walls"]}
    fronts = {t["id"]: t["fronts"] for t in before["tiles"]}
    search = {}
    for row in rows:
        sid = row["id"]
        last = history[sid]
        row["opportunity"] = opportunity(row, last, fronts[sid])
        # Spend the additional query budget only where the previous search was cut short.
        search[sid] = {"pages": pages if row["refine"] else min(48, pages),
                       "depth": 5 if row["refine"] else 4}
        if partner_limit:
            search[sid]["partnerLimit"] = partner_limit
        last_diagnostics = last.get("diagnostics", {})
        pending = sorted(wid for wid, reason in last_diagnostics.get("checks", {}).items()
                         if reason == "notSelected" and wid in targets[sid] and wid in measured)
        if pending:
            search[sid]["priority"] = pending
            search[sid]["expedite"] = not last_diagnostics.get("priority", {}).get("expedite", False)
        else:
            search[sid]["preflight"] = True
            if control_limit:
                search[sid]["controlLimit"] = min(control_limit, limit)
        if last.get("newSegments") == 0 and not last.get("confirmedColors"):
            search[sid]["retry"] = True
            row["previousGap"] = "no-selection" if not last.get("selected") else "no-measurement"

    rows.sort(key=lambda row: rank(row, passes, search))
    scripts = [digest(Path(__file__).with_name("regional_"+name+".py").read_bytes())
               for name in ("adaptive", "adaptive_campaign", "adaptive_gaps", "revisit_views", "adaptive_views",
                            "adaptive_recovery", "adaptive_diagnostics", "adaptive_exchange",
                            "adaptive_photometry", "adaptive_visibility", "adaptive_selection", "adaptive_comparison", "adaptive_resampling",
                            "adaptive_controls", "adaptive_partners", "mapillary", "revisit_audit", "facade_ai",
                            "facade_ai_model", "facade_ai_rectified", "pbr_survey")]
    scripts.extend(digest(Path(__file__).with_name(name+".py").read_bytes()) for name in ("facade_photos", "facades"))
    ids = [r["id"] for r in rows]
    plan = campaign.seal({"schemaVersion": 1, "kind": "adaptive-revisit", "worldRevision": revision,
                          "historicalClippingReview": clipped,
                          "sourcePlan": source["revision"], "scripts": scripts,
                          "initialLimit": limit, "photoLimit": limit + partner_limit,
                          "controlLimit": control_limit, "pageLimit": pages, "search": search, "aiFrames": ai_frames,
                          "passes": passes, "owners": rows,
                          "batches": [ids[i:i+12] for i in range(0, len(ids), 12)]})
    return before, plan, targets


def select(plan, first, count):
    batches = plan["batches"]
    if count == "all":
        count = len(batches)-first+1
    require(1 <= first <= len(batches) and 1 <= count <= len(batches)-first+1, "Invalid batch range")
    return [sid for batch in batches[first-1:first-1+count] for sid in batch]


def load_fronts(index, sid):
    data = read(index/(sid+".json"))
    return {w["wallId"]: w for b in data["buildings"] for w in b["fronts"]}


def validate_details(part, plan, previous):
    stats = part["report"]
    search = stats["search"]
    require(0 <= stats["wallsWithHits"] <= stats["pairedWalls"] <= stats["newSegments"]
            and 0 <= stats["inferences"] <= min(plan["aiFrames"], stats["analyzed"])
            and 1 <= search["pages"] <= plan["pageLimit"] and search["unresolved"] >= 0
            and bool(search["unresolved"]) == stats["truncated"], "Invalid inventory receipt")
    fresh = {w["wallId"]: w for w in part["walls"] if w["wallId"] not in previous}
    require(fresh.keys() == part["details"].keys() and stats["newSegments"] == len(fresh),
            "Wrong detail coverage")
    for wid, values in part["details"].items():
        sources = {s["imageId"] for s in fresh[wid]["sources"]}
        material = values["material"]
        if material["status"] == "candidate":
            require(material["kind"] == fresh[wid]["estimatedMaterial"]
                    and len(set(material["imageIds"])) == 2 and set(material["imageIds"]) <= sources,
                    "Unsupported material")
        else:
            require(material["status"] == "review", "Invalid material status")
        for hit in values.get("streetFacingCandidates", []):
            require(hit["kind"] in ("window", "door", "balcony") and hit["status"] == "candidate"
                    and len(set(hit["imageIds"])) == 2 and set(hit["imageIds"]) <= sources
                    and hit["baselineM"] >= 2 and hit["iou"] >= .45
                    and views.ai.plausible(hit["kind"], hit["rectM"]), "Unsupported detail")


def validate_diagnostics(part, expected, targets, policy, limit, excluded=frozenset()):
    search = part["report"]["search"]
    gaps.validate_paths(search["frontier"], search["unresolved"], policy.get("depth", 4))
    roots = policy.get("windows", [""])
    require(all(any(path.startswith(root) for root in roots) for path in search["frontier"])
            and search.get("partialScope", False) == (roots not in ([""], list("0123"))),
            "Inventory outside planned windows")
    partners.validate(part, policy, limit, excluded)
    diagnostics.validate(part, expected, len(targets), policy, limit - policy.get("partnerLimit", 0))
    comparison.validate(part, targets, policy)
    resampling.validate(part)
    controls.validate(part, policy, excluded)


def collect(prior, owners, plan, parts, targets):
    """Replay the additive survey, keeping color corroboration separate from raw walls."""
    excluded = revisit.excluded_images(prior)
    result = revisit.collect(prior, owners, parts, set(parts), targets, excluded)
    previous = survey.previous(prior, prior["worldRevision"], owners)
    checks = dict(prior.get("colorChecks", {}))
    for sid, part in parts.items():
        report = part["report"]
        policy = plan["search"][sid]
        fresh = part["colorChecks"]
        require(report["search"]["pages"] <= policy["pages"]
                and report["search"]["maxDepth"] <= policy["depth"]
                and report["adaptivePass"] == plan["passes"][sid]+1
                and report["confirmedColors"] == len(fresh)
                and fresh.keys() <= targets[sid] and not checks.keys() & fresh.keys(),
                "Invalid recovery receipt")
        expected = {w["wallId"] for w in previous.get(sid, [])} & targets[sid]
        validate_diagnostics(part, expected, targets[sid], policy, plan["photoLimit"], excluded)
        recovery.validate(previous.get(sid, []), fresh, set(report["analyzedIds"]))
        checks.update(fresh)
    if checks:
        result.pop("revision")
        result = campaign.seal({**result, "colorChecks": checks})
    return result


def publish(args, plan, before, prior, owners, parts, targets):
    old = {w["wallId"] for w in prior["walls"]}
    for part in parts.values():
        validate_details(part, plan, old)
    result = collect(prior, owners, plan, parts, targets)
    require(not args.out.exists(), "Choose a new output folder")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out.parent) as tmp:
        dest = Path(tmp)/"output"
        dest.mkdir()
        campaign.atomic(dest/"observations.json", result)
        after, _ = regional_fronts.build(args.world, args.revision, args.cache, dest/"index", result)
        original = {t["id"]: t for t in before["tiles"]}
        for tile in after["tiles"]:
            sid = tile["id"]
            prev = original[sid]
            require(tile["fronts"] == prev["fronts"] and tile["measuredTints"] >= prev["measuredTints"]
                    and (sid in parts or tile == prev), "Front regression")
        evidence = audit.audit(prior, dest)
        reports = [p["report"] for p in parts.values()]
        details = {wid: row for part in parts.values() for wid, row in part["details"].items()}
        sectors = {sid: part["comparison"] for sid, part in parts.items()}
        summary = comparison.summarize(sectors)
        paired = campaign.seal({"schemaVersion": 1, "plan": plan["revision"], "index": after["revision"],
                                "summary": summary, "sectors": sectors})
        campaign.atomic(dest/"comparison.json", paired)
        retries = {sid: part["resampling"] for sid, part in parts.items()}
        decisions = {sid: partners.decisions(part.get("partners", {})) for sid,part in parts.items()}
        comparison.write_csv(dest/"comparison.csv", sectors, retries, decisions)
        retry_summary = resampling.report(dest/"resampling.csv", sectors, retries, decisions)
        dense = campaign.seal({"schemaVersion": 2, "comparison": paired["revision"],
                               "summary": retry_summary, "sectors": retries})
        campaign.atomic(dest/"resampling.json", dense)
        review = {"partners": partners.publish(dest, parts, dense["revision"]),
                  "controls": controls.publish(dest, parts, paired["revision"]),
                  "comparison": summary, "resampling": retry_summary,
                  "worldRevision": args.revision, "plan": plan["revision"], "index": after["revision"],
                  "before": before["totals"], "after": after["totals"], "processed": len(parts),
                  "diagnostics": diagnostics.aggregate(reports, plan["search"]),
                  "historicalClippingReview": plan["historicalClippingReview"],
                  "confirmedColors": sum(t["confirmedColors"] for t in reports),
                  "tintConfidence": evidence["tintConfidence"],
                  "noSelections": sorted(t["tile"] for t in reports if not t["selected"]),
                  "inconclusive": sorted(t["tile"] for t in reports if t["selected"]
                                         and not (t["newSegments"] or t["confirmedColors"])),
                  "inferences": sum(t["inferences"] for t in reports),
                  "pairedWalls": sum(t["pairedWalls"] for t in reports),
                  "wallsWithHits": sum(t["wallsWithHits"] for t in reports),
                  "pages": sum(t["search"]["pages"] for t in reports),
                  "analyzed": sum(t["analyzed"] for t in reports),
                  "distinctImages": len({key for t in reports for key in t["analyzedIds"]}),
                  "truncated": sorted(t["tile"] for t in reports if t["truncated"]),
                  "materialStatus": Counter(v["material"]["status"] for v in details.values()),
                  "neuralCandidates": Counter(h["kind"] for v in details.values()
                                              for h in v.get("streetFacingCandidates", []))}
        campaign.atomic(dest/"evidence.json", evidence)
        # Keep reviewed evidence from earlier passes even for revisited owners.
        old_details = args.index.parent/"details.json"
        if old_details.exists():
            prior_details = read(old_details)
            require(prior_details["revision"] == digest(encoded({
                    k: v for k, v in prior_details.items() if k != "revision"}))
                    and prior_details["review"]["index"] == before["revision"]
                    and prior_details["walls"].keys() <= old
                    and not details.keys() & prior_details["walls"].keys(), "Stale detail evidence")
            details.update(prior_details["walls"])
        progress = series.report(plan, result, after)
        review["campaign"] = progress["revision"]
        if plan.get("recovery"):
            review["gaps"] = gaps.export(dest, plan, after, result)
        campaign.atomic(dest/"campaign.json", progress)
        (dest/"campaign.md").write_text(series.markdown(progress), encoding="utf-8")
        campaign.atomic(dest/"details.json", campaign.seal({"review": review, "walls": details}))
        campaign.atomic(dest/"queue.json", plan)
        logging.info("Coverage %s", review)
        dest.rename(args.out)


def run(args):
    regional_archive.verify_world(args.world, args.revision)
    root = read(args.world/"world.json")
    owners = regional_facades.owned(root, args.world)
    tiles = {t["id"]: t for t in root["tiles"]}
    prior = read(args.observations)
    previous = survey.previous(prior, args.revision, owners)
    before, plan, targets = queue(args.index, prior, tiles, args.revision, args.limit,
                                  args.pages, args.ai_frames, args.controls, args.partners)
    if args.recover_gaps:
        _, pending = series.verified_progress(args.index.parent, plan, prior, before)
        require(not pending, "Finish the active campaign before starting recovery")
        plan = gaps.restrict(plan, before, prior)
    elif args.continue_campaign:
        plan = series.resume(args.index.parent, plan, prior, before)
        if plan.get("recovery"):
            plan = gaps.restrict(plan, before, prior, continuing=True)
    chosen = select(plan, args.first, args.count)
    require(not args.expected or args.expected == plan["revision"], "Plan changed between jobs")
    state = args.state/plan["revision"]
    if args.action == "plan":
        campaign.atomic(args.out/"queue.json", plan)
        if plan.get("recovery"):
            gaps.export(args.out, plan, before, prior)
        numbers = plan.get("batchNumbers", list(range(1, len(plan["batches"])+1)))
        selected = [n for n, batch in zip(numbers, plan["batches"]) if batch[0] in chosen]
        logging.info("Original batches %s, %s sectors", selected, len(chosen))
        campaign.atomic(args.out/"selection.json", {"plan": plan["revision"], "batches": selected,
                                                   "sectors": chosen, "maxSelections": args.limit*len(chosen),
                                                   "maxPartners": args.partners*len(chosen),
                                                   "maxControls": sum(plan["search"][s].get("controlLimit", 0)
                                                                      for s in chosen)})
        return
    if args.action == "scan":
        require(0 <= args.shard < args.shards <= 8, "Invalid shard")
        token = os.environ.pop("MAPILLARY_ACCESS_TOKEN", None)
        require(token, "Missing Mapillary credential")
        if args.resume:
            require(state.is_dir(), "Mismatched resume plan")
        campaign.atomic(state/"plans"/f"{args.shard}.json", plan)
        detector = views.ai.Detector(args.model) if args.ai_frames else None
        excluded = revisit.excluded_images(prior)
        failures = []
        for sid in chosen[args.shard::args.shards]:
            saved = campaign.checkpoint(state, plan, sid, owners)
            known = {w["wallId"] for w in previous.get(sid, [])}
            if saved:
                validate_details(saved, plan, known)
                validate_diagnostics(saved, known & targets[sid], targets[sid],
                                     plan["search"][sid], plan["photoLimit"], excluded)
                continue
            try:
                data = views.scan(args.world, tiles, owners, sid, plan, token, previous.get(sid, []),
                                  targets[sid], excluded, load_fronts(args.index, sid), detector)
                part = campaign.seal({"campaign": plan["revision"], **data})
                campaign.validate_part(part, plan, sid, owners)
                validate_details(part, plan, known)
                validate_diagnostics(part, known & targets[sid], targets[sid],
                                     plan["search"][sid], plan["photoLimit"], excluded)
                campaign.atomic(state/(sid+".json"), part)
                logging.info("Saved %s with %d new observations", sid, part["report"]["newSegments"])
            except (RuntimeError, OSError, ValueError, TypeError, KeyError) as exc:
                logging.warning("Failed sector %s (%s)", sid, type(exc).__name__)
                failures.append(sid)
        require(not failures, f"Incomplete owners: {failures}")
        return
    parts = {sid: campaign.checkpoint(state, plan, sid, owners) for sid in chosen}
    missing = [sid for sid, part in parts.items() if not part]
    require(not missing, f"Incomplete checkpoints: {missing}")
    publish(args, plan, before, prior, owners, parts, targets)


def arguments(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["plan", "scan", "collect"])
    for name in ("world", "observations", "index", "state", "out", "cache"):
        parser.add_argument("--"+name, type=Path, required=True)
    for name, default in (("limit", 24), ("pages", 48), ("first", 1),
                          ("shard", 0), ("shards", 1), ("ai-frames", 0), ("controls", 4), ("partners", 4)):
        parser.add_argument("--"+name, type=int, default=default)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--continue-campaign", action="store_true")
    mode.add_argument("--recover-gaps", action="store_true")
    parser.add_argument("--count", type=lambda v: v if v == "all" else int(v), default=1)
    parser.add_argument("--model", type=Path)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--expected")
    parser.add_argument("--resume", action="store_true")
    return parser.parse_args(argv)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    run(arguments())
