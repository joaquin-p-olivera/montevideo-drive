"""Audit substitutions on the original targets, isolated from survey evidence."""
from collections import Counter
import csv

import numpy as np

import regional_adaptive_comparison as comparison
import regional_adaptive_diagnostics as diagnostics
import regional_adaptive_photometry as light
import regional_adaptive_recovery as recovery
import regional_adaptive_resampling as resampling
import regional_campaign as campaign
import regional_mapillary as survey
from regional_world import digest, encoded, require


def order(pair):
    # Thin independently of the number of useful samples and the inventory order.
    return digest(encoded([pair["original"], pair["replacement"]]))


def schedule(pairs, analyzed, limit):
    for pair in pairs:
        if pair["replacement"] not in analyzed:
            yield "replacementUnavailable"
        elif limit:
            limit -= 1
            yield "attempt"
        else:
            yield "overBudget"


def acquire(screen, focus, observations, analyzed, limit, token, camera_for):
    """Reuse production samples before dense retries. Only fetch displaced originals."""
    terrain, scene, blockers = screen.context
    pairs = sorted((dict(original=old, replacement=new, targets=sorted(focus[k] for k in targets))
                    for new, (old, targets) in screen.swaps.items()), key=order)
    pending = []
    for pair, status in zip(pairs, schedule(pairs, analyzed, limit), strict=True):
        pair["status"] = status
        if status == "attempt":
            pending.append(pair)
    if not pending:
        return pairs

    keys = {wid: k for k, wid in focus.items()}
    items = [screen.images[p["original"]] for p in pending]
    for pair, result in zip(pending, survey.stream_images(items, token), strict=True):
        if isinstance(result, str):
            pair["status"] = "originalUnavailable"
            continue
        meta, image = result
        require(str(meta["id"]) == pair["original"], "Mismatched control image")
        cam = camera_for(meta, image, terrain)
        if not np.isfinite(cam.c).all():
            pair["status"] = "unknownGround"
            continue
        stats, sites = Counter(), {}
        measured = {k: comparison.observation(meta, cam, values)
                    for k, *values in light.measure(cam, image, scene, blockers, stats, sites)}
        pair.update(status="compared", frame=comparison.frame(stats), walls={})
        for wid in pair["targets"]:
            k = keys[wid]
            old = measured.get(k)
            # Copy only scalar votes and relative camera offsets. Never append to the
            # actual observations, even for walls with no production samples.
            samples = list(observations.get(k, ()))
            if old:
                samples.append(old)
            samples.sort(key=lambda v: v["id"])
            pair["walls"][wid] = dict(sites=sites.get(k, {}), samples=old["samples"] if old else 0,
                                      votes=resampling.evidence(samples) if samples else [])
    return pairs


def validate(part, policy, excluded):
    limit = policy.get("controlLimit", 0)
    require(("controls" in part) == bool(limit), "Missing or unexpected controls")
    if not limit:
        return
    pairs = part["controls"]
    stats = part["report"]["diagnostics"]["preflight"]
    data = part["comparison"]
    frames = data["frames"]
    walls = {w["wallId"]: w for w in part["walls"]}
    require(isinstance(pairs, list) and len(pairs) == stats["replaced"]
            and all(isinstance(p, dict) and all(isinstance(p.get(k), str) and p[k].isascii()
                    and p[k].isdigit() for k in ("original", "replacement")) for p in pairs)
            and pairs == sorted(pairs, key=order), "Invalid control pairs")
    originals = {p["original"] for p in pairs}
    replacements = {p["replacement"] for p in pairs}
    require(len(originals) == len(replacements) == len(pairs) and originals.isdisjoint(replacements)
            and originals.isdisjoint(frames) and originals.isdisjoint(excluded)
            and replacements.isdisjoint(excluded)
            and sorted(replacements & frames.keys()) == stats["analyzedIds"], "Invalid control identities")

    for pair, expected in zip(pairs, schedule(pairs, frames, limit), strict=True):
        status = pair["status"]
        fields = {"original", "replacement", "targets", "status"}
        if status == "compared":
            fields.update(("frame", "walls"))
        ids = pair["targets"]
        require(pair.keys() == fields and isinstance(ids, list) and ids and ids == sorted(set(ids))
                and set(ids) <= data["walls"].keys(), "Invalid control targets")
        require(status in {"compared", "originalUnavailable", "unknownGround"} if expected == "attempt"
                else status == expected, "Invalid control allocation")
        if status != "compared":
            continue
        comparison.validate_frame(pair["frame"])
        require(isinstance(pair["walls"], dict) and pair["walls"].keys() == set(ids),
                "Incomplete control evidence")
        for wid, wall in pair["walls"].items():
            require(isinstance(wall, dict) and wall.keys() == {"samples", "sites", "votes"}
                    and isinstance(wall["sites"], dict), "Invalid control observation")
            comparison.validate_view(dict(legacy=0, adaptive=wall["samples"], sites=wall["sites"]), pair["frame"])
            support = {k: v["adaptive"] for k, v in data["walls"][wid]["views"].items() if v["adaptive"]}
            if wall["samples"]:
                support[pair["original"]] = wall["samples"]
            if support:
                resampling.validate_votes(wall["votes"], support, min(support))
            else:
                require(wall["votes"] == [], "Unsupported control votes")
            # Reject a non-replayable receipt before it can be resumed.
            compare(pair, wid, data, walls)


def decision(samples, prior):
    if prior is not None:
        return recovery.assess(prior, samples)[0]
    return diagnostics.missing_reason(samples, survey.summarize(samples) is not None)


def outcome(original, replacement):
    if original and replacement:
        return "both"
    if original:
        return "originalOnly"
    return "replacementOnly" if replacement else "neither"


def compare(pair, wid, data, walls):
    """Switch exactly one camera, holding all other selected votes fixed."""
    row = data["walls"][wid]
    prior = walls[wid] if row["group"] == "checks" else None
    view = pair["walls"][wid]
    old = dict(adaptive=view["samples"], sites=view["sites"])
    new = row["views"].get(pair["replacement"], dict(adaptive=0, sites={}))
    before = decision([v for v in view["votes"] if v["id"] != pair["replacement"]], prior)
    after = decision([v for v in view["votes"] if v["id"] != pair["original"]], prior)
    success = "confirmed" if prior is not None else "measured"
    require((after == success) == (row["adaptive"] == success), "Mismatched control replay")
    return dict(originalSamples=old["adaptive"], replacementSamples=new["adaptive"],
                originalStage=comparison.stage(old, pair["frame"]),
                replacementStage=comparison.stage(new, data["frames"][pair["replacement"]]),
                support=outcome(old["adaptive"], new["adaptive"]), originalDecision=before,
                replacementDecision=after, acceptance=outcome(before == success, after == success))


def publish(dest, parts, revision):
    """Produce a replayable sidecar and one CSV row per pair and intended target."""
    totals = Counter(compared=0, originalUnavailable=0, unknownGround=0, replacementUnavailable=0, overBudget=0)
    outcomes = {k: Counter(both=0, neither=0, originalOnly=0, replacementOnly=0)
                for k in ("photos", "support", "missing", "checks")}
    sectors = {}
    with (dest/"controls.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=(
            "sector", "original", "replacement", "status", "wallId", "group",
            "originalSamples", "replacementSamples", "originalStage", "replacementStage",
            "support", "originalDecision", "replacementDecision", "acceptance"))
        writer.writeheader()
        for sid, part in sorted(parts.items()):
            data = part["comparison"]
            walls = {w["wallId"]: w for w in part["walls"]}
            sectors[sid] = part.get("controls", [])
            for pair in sectors[sid]:
                totals[pair["status"]] += 1
                hits = Counter()
                for wid in pair["targets"]:
                    group = data["walls"][wid]["group"]
                    row = dict(sector=sid, wallId=wid, group=group, status=pair["status"],
                               original=pair["original"], replacement=pair["replacement"])
                    if pair["status"] == "compared":
                        row.update(compare(pair, wid, data, walls))
                        outcomes["support"][row["support"]] += 1
                        outcomes[group][row["acceptance"]] += 1
                        hits["original"] += bool(row["originalSamples"])
                        hits["replacement"] += bool(row["replacementSamples"])
                    writer.writerow(row)
                if pair["status"] == "compared":
                    outcomes["photos"][outcome(hits["original"], hits["replacement"])] += 1
    summary = dict(pairs=totals, attempted=totals["compared"] + totals["originalUnavailable"] + totals["unknownGround"],
                   **outcomes)
    campaign.atomic(dest/"controls.json", campaign.seal(dict(schemaVersion=1, comparison=revision,
                                                             summary=summary, sectors=sectors)))
    return summary
