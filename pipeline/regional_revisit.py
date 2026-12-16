"""Second-pass owner survey with a sealed plan, additive receipts and independent replay."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import logging
import os
from pathlib import Path
import tempfile

import regional_archive
import regional_campaign as campaign
import regional_facades
import regional_fronts as fronts
import regional_fronts_preview as preview
import regional_mapillary as survey
import regional_revisit_views as views
from regional_world import digest, encoded, read, require

LOG = logging.getLogger(__name__)


def excluded_images(prior):
    return ({str(s["imageId"]) for w in prior["walls"] for s in w["sources"]}
            | {k for t in prior["tiles"] for k in t.get("analyzedIds", [])}
            | set(prior.get("revisitHistory", [])))


def plan(folder, prior, tiles, revision, limit, start, take, include_limited=False):
    index = read(folder/"index.json")
    seed = campaign.campaign(index, prior, tiles, revision, limit)
    require(2 <= limit <= 48 and all(t["surveyed"] for t in index["tiles"]), "Finish the first pass first")
    sources = {t["tile"]: t for t in prior["tiles"]}
    known = {w["wallId"] for w in prior["walls"]}
    owners = []
    targets = {}
    for t in index["tiles"]:
        sid = t["id"]
        path = folder/(sid+".json")
        require(digest(path.read_bytes()) == t["sha256"], "Damaged front tile")
        data = read(path)
        walls = [w for b in data["buildings"] for w in b["fronts"]]
        require(data["id"] == sid and len(walls) == t["fronts"], "Wrong owner index")
        missing = {w["wallId"] for w in walls if "appearance" not in w}
        require(len(missing) == t["missingPhotos"], "Inconsistent coverage")
        # A retained measurement on a non-street wall is never overwritten.
        targets[sid] = missing-known
        if include_limited:
            limited = {w["wallId"] for w in walls if w.get("appearance", {}).get("confidence") == "limited"}
            require(limited <= known and limited.isdisjoint(prior.get("colorChecks", {})), "Stale color targets")
            targets[sid].update(limited)
        if targets[sid]:
            owners.append({"id": sid, "targets": len(targets[sid]), "empty": not t["measuredTints"],
                           "refine": sources[sid]["truncated"]})
            if include_limited:
                owners[-1].update(limited=len(limited), missing=len(targets[sid])-len(limited))
    owners.sort(key=lambda r: (-r["targets"], not r["refine"], r["id"]))
    # Reserve one early slot for a zero-yield owner, then continue by remaining gaps.
    empty = next((i for i,r in enumerate(owners) if r["empty"]), None)
    if empty is not None and empty > 3:
        owners.insert(3, owners.pop(empty))
    require(0 <= start < len(owners) and take > 0, "Invalid owner range")
    order = [r["id"] for r in owners]
    selected = order[start:start+take]
    batches = [{"batch": i//12+1, "pending": order[i:i+12], "retained": []}
               for i in range(0, len(order), 12)]
    scripts = [digest(Path(m.__file__).read_bytes()) for m in (views, campaign, fronts)]
    scripts.append(digest(Path(__file__).read_bytes()))
    frozen = campaign.seal({"schemaVersion": 1, "kind": "regional-revisit", "seed": seed["revision"],
                            "worldRevision": revision, "priorRevision": prior["revision"],
                            "indexRevision": index["revision"], "photoLimit": limit, "scripts": scripts,
                            "owners": owners, "batches": batches})
    return index, frozen, targets, selected


def collect(prior, owners, reports, chosen, targets, excluded):
    """Allow only new target walls. Always preserve the full unselected owner set."""
    previous = survey.previous(prior, prior["worldRevision"], owners)
    walls, buildings, tiles = [], [], []
    for row in prior["tiles"]:
        sid = row["tile"]
        if sid not in chosen:
            tiles.append(row)
            continue
        part = reports[sid]
        report = part["report"]
        old = {w["wallId"]: w for w in previous.get(sid, [])}
        new = {w["wallId"]: w for w in part["walls"]}
        ids = set(report["analyzedIds"])
        require(len(ids) == report["analyzed"] and ids.isdisjoint(excluded)
                and all(k.isascii() and k.isdigit() for k in ids), "Invalid image history")
        require(all(new.get(k) == w for k,w in old.items()) and new.keys()-old.keys() <= targets[sid],
                "Non-additive measurement")
        for key in new.keys()-old.keys():
            sources = {str(s["imageId"]) for s in new[key]["sources"]}
            require(len(sources) >= 2 and sources <= ids, "Unverified observation sources")
        tiles.append(report)
        walls.extend(part["walls"])
        buildings.extend(part["buildings"])
    result = {k:v for k,v in prior.items() if k not in ("revision", "walls", "buildings", "tiles")}
    result.update(priorRevision=prior["revision"], tiles=tiles, revisitHistory=sorted(excluded))
    for name, changed in (("walls",walls), ("buildings",buildings)):
        result[name] = [r for r in prior[name] if owners[r["buildingId"]][0]["owner"] not in chosen]+changed
    result = campaign.seal(result)
    survey.previous(result, prior["worldRevision"], owners)
    return result


def review(index, folder, owners, dest):
    """Export a bounded PBR sample with evidence-ranked owners and explicit provenance."""
    ranked = sorted(index["tiles"], key=lambda r: (-r["measuredTints"], r["id"]))
    picked = [r["id"] for r in ranked if r["measuredTints"]][:3]
    if not picked:
        return {}
    tiles = preview.select(folder, index, owners, picked, None)
    for tile in tiles:
        tile["walls"] = [w for w in tile["walls"] if w["appearanceSource"] == "mapillary"]
    stats = preview.prepare(tiles, owners, False)
    dest.mkdir()
    descriptions = [preview.regional_pbr.export_tile(dest, t, t["walls"]) for t in tiles]
    campaign.atomic(dest/"facades.json", campaign.seal({"kind":"revisit-preview", "schemaVersion":1,
                    "inspectionOnly":True, "indexRevision":index["revision"], "worldRevision":index["worldRevision"],
                    "crs":index["crs"], "axes":["east","up","south"], "verticalReference":index["verticalReference"],
                    "tiles":descriptions, "stats":stats}))
    return stats


def offline_plan(current, archived, expected):
    """Verify an explicitly pinned historical plan for read-only replay, never a live resume."""
    body = {k:v for k,v in archived.items() if k != "revision"}
    require(archived["revision"] == expected == digest(encoded(body)), "Wrong archived plan")
    require({**current, "scripts": archived["scripts"], "revision": expected} == archived,
            "Archived inputs or targets changed")
    return archived


def run(args):
    regional_archive.verify_world(args.world, args.revision)
    world = read(args.world/"world.json")
    tiles = {t["id"]: t for t in world["tiles"]}
    owners = regional_facades.owned(world, args.world)
    prior = read(args.observations)
    cached = survey.previous(prior, args.revision, owners)
    before, frozen, targets, selected = plan(args.index, prior, tiles, args.revision,
                                             args.limit, args.start, args.take)
    if args.offline_plan:
        require(not args.live and not args.plan_only, "Offline replay only")
        require(len(args.offline_plan) == 64 and all(c in "0123456789abcdef" for c in args.offline_plan),
                "Expected a plan digest")
        archived = read(args.state/args.offline_plan/"plan.json")
        frozen = offline_plan(frozen, archived, args.offline_plan)
    excluded = excluded_images(prior)
    refine = {r["id"]: r["refine"] for r in frozen["owners"]}
    state = args.state/frozen["revision"]
    require(not args.out.exists(), "Choose a fresh destination")
    if not args.offline_plan:
        state.mkdir(parents=True, exist_ok=True)
        campaign.atomic(state/"plan.json", frozen)
    status = {"plan": frozen["revision"], "batches": len(frozen["batches"]), "selectedOwners": selected,
              "excludedImages":len(excluded), "before":before["totals"], "targets":sum(map(len, targets.values()))}
    token = os.environ.pop("MAPILLARY_ACCESS_TOKEN", None) if args.live else None

    def scan(sid):
        if campaign.checkpoint(state, frozen, sid, owners):
            return
        try:
            stats, walls, rows = views.measure(args.world, tiles, owners, sid, args.limit, token,
                                               cached.get(sid, []), targets[sid], excluded, refine[sid])
            part = campaign.seal({"campaign":frozen["revision"], "report":stats, "walls":walls, "buildings":rows})
            campaign.validate_part(part, frozen, sid, owners)
            campaign.atomic(state/(sid+".json"), part)
        except (ValueError, RuntimeError, OSError, KeyError, TypeError) as exc:
            LOG.warning("Incomplete sector %s (%s)", sid, type(exc).__name__)

    if args.live:
        require(token, "Missing Mapillary credential")
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(scan, selected))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out.parent) as tmp:
        dest = Path(tmp)/"result"
        dest.mkdir()
        index, folder = before, args.index
        if not args.plan_only:
            parts = {sid:campaign.checkpoint(state, frozen, sid, owners) for sid in selected}
            missing = [sid for sid,part in parts.items() if not part]
            if not args.offline_plan:
                campaign.atomic(state/"missing.json", missing)
            require(not missing, f"Incomplete owner receipts: {missing}")
            combined = collect(prior, owners, parts, set(selected), targets, excluded)
            folder = dest/"index"
            index, _ = fronts.build(args.world, args.revision, Path(tmp)/"cache", folder, combined)
            old = {t["id"]:t for t in before["tiles"]}
            for t in index["tiles"]:
                row = old[t["id"]]
                require(t["fronts"] == row["fronts"] and t["measuredTints"] >= row["measuredTints"]
                        and (t["id"] in parts or t["sha256"] == row["sha256"]), "Unexpected front changes")
            campaign.atomic(dest/"observations.json", combined)
            reports = [parts[k]["report"] for k in selected]
            status.update(after=index["totals"], analyzed=sum(t["analyzed"] for t in reports),
                          distinctAnalyzed=len({k for t in reports for k in t["analyzedIds"]}),
                          gains={t["id"]:t["measuredTints"]-old[t["id"]]["measuredTints"]
                                 for t in index["tiles"] if t["id"] in parts})
        status["preview"] = review(index, folder, owners, dest/"preview")
        status["openingCandidates"] = index["openingCandidates"]
        campaign.atomic(dest/"queue.json", frozen)
        campaign.atomic(dest/"review.json", status)
        dest.rename(args.out)
    LOG.info("Revisit %s", status)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("world", "index", "observations", "state", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--start", type=int, default=0)
    parser.add_argument("--take", type=int, default=4)
    parser.add_argument("--limit", type=int, default=16)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--live", action="store_true")
    mode.add_argument("--plan-only", action="store_true")
    mode.add_argument("--offline-plan", help="Pinned historical plan SHA-256 for read-only replay")
    run(parser.parse_args())


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
