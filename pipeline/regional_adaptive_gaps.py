"""Plan bounded retries and locate sectors that need complementary street imagery."""
from collections import Counter
import csv
import json

import regional_campaign as campaign
from regional_mapillary import INVERSE
from regional_world import index_of, require, tile_bounds


MAX_DEPTH = 7


def validate_paths(paths, count, depth=MAX_DEPTH):
    """Paths are disjoint quadtree leaves relative to the original survey bounds."""
    require(isinstance(paths, list) and len(paths) == count
            and all(isinstance(p, str) and 1 <= len(p) <= depth and set(p) <= set("0123") for p in paths),
            "Invalid inventory frontier")
    ordered = sorted(paths)
    require(not any(b.startswith(a) for a, b in zip(ordered, ordered[1:])), "Overlapping inventory windows")


def reason(tile, report):
    if report["truncated"]:
        return "partialInventory"
    if not tile["missingPhotos"]:
        return None
    photos = report["diagnostics"]["photos"]
    if report["search"].get("partialScope") and not report["selected"]:
        return "partialScope"
    if not report["selected"]:
        if not report["inventory"]:
            return "emptyInventory"
        if photos.get("notSelected"):
            return "insufficientViews"
        if photos.get("noVisibleTarget"):
            return "noVisibleTarget"
        if photos.get("history") == report["inventory"]:
            return "historyExhausted"
        return "invalidContext"
    if not report["analyzed"]:
        return "transferFailure"
    if not tile["measuredTints"] or photos.get("noTargetSamples") == report["analyzed"]:
        return "noUsableSamples"
    return None


def identify(index, observations):
    """Use the latest report for every owner, including earlier batches."""
    history = {t["tile"]: t for t in observations["tiles"]}
    rows = []
    for tile in index["tiles"]:
        sid = tile["id"]
        last = history[sid]
        issue = reason(tile, last)
        if not issue:
            continue
        search = last["search"]
        # A partial search or a failed transfer cannot establish an imagery shortage.
        review = issue in ("emptyInventory", "insufficientViews", "noVisibleTarget", "historyExhausted")
        west, south, east, north = INVERSE.transform_bounds(*tile_bounds(*index_of(sid)))
        photos = last["diagnostics"]["photos"]
        rows.append(dict(sector=sid, reason=issue, reviewSources=review,
                         history=photos.get("history", 0), noVisibleTarget=photos.get("noVisibleTarget", 0),
                         notSelected=photos.get("notSelected", 0), noTargetSamples=photos.get("noTargetSamples", 0),
                         missing=tile["missingPhotos"], measured=tile["measuredTints"],
                         unresolved=search["unresolved"], inventory=last["inventory"],
                         selected=last["selected"], analyzed=last["analyzed"],
                         west=round(west, 7), south=round(south, 7), east=round(east, 7), north=round(north, 7)))
    return sorted(rows, key=lambda r: (not r["unresolved"], bool(r["measured"]), -r["missing"], r["sector"]))


def restrict(plan, index, observations, *, continuing=False):
    rows = identify(index, observations)
    history = {t["tile"]: t for t in observations["tiles"]}
    available = {r["id"]: r for r in plan["owners"]}
    selected = {r["sector"]: r for r in rows if r["sector"] in available}
    ids = list(plan["search"]) if continuing else list(selected)
    require(ids and set(ids) <= selected.keys(), "No matching recovery targets")
    search = {}
    for sid in ids:
        policy = dict(plan["search"][sid], retry=True, recovery=selected[sid]["reason"])
        if selected[sid]["unresolved"]:
            previous = history[sid]["search"]
            # Legacy reports only counted leaves. Bypass their saturated root.
            paths = previous.get("frontier")
            if paths is not None:
                validate_paths(paths, previous["unresolved"])
            policy.update(depth=MAX_DEPTH, windows=paths or list("0123"))
        search[sid] = policy
    data = {k: v for k, v in plan.items() if k != "revision"}
    if not continuing:
        data.update(owners=[available[s] for s in ids], batches=[ids[i:i+12] for i in range(0, len(ids), 12)])
    return campaign.seal(dict(data, search=search, recovery=True))


def export(dest, plan, index, observations):
    rows = identify(index, observations)
    summary = dict(sectors=len(rows), reasons=Counter(r["reason"] for r in rows),
                   missing=sum(r["missing"] for r in rows), unmeasured=sum(not r["measured"] for r in rows),
                   unresolved=sum(r["unresolved"] for r in rows),
                   reviewSources=sum(r["reviewSources"] for r in rows))
    report = campaign.seal(dict(schemaVersion=1, kind="photo-gaps", plan=plan["revision"],
                                index=index["revision"], observations=observations["revision"],
                                summary=summary, sectors=rows))
    campaign.atomic(dest/"gaps.json", report)
    with (dest/"gaps.csv").open("w", newline="", encoding="utf-8") as file:
        fields = ("sector reason reviewSources missing measured unresolved inventory selected analyzed "
                  "history noVisibleTarget notSelected noTargetSamples west south east north")
        writer = csv.DictWriter(file, fieldnames=fields.split())
        writer.writeheader()
        writer.writerows(rows)
    features = []
    for row in rows:
        w, s, e, n = tile_bounds(*index_of(row["sector"]))
        ring = [[round(v, 7) for v in INVERSE.transform(x, y)]
                for x, y in ((w,s), (e,s), (e,n), (w,n), (w,s))]
        features.append(dict(type="Feature", id=row["sector"], properties=row,
                             geometry=dict(type="Polygon", coordinates=[ring])))
    collection = dict(type="FeatureCollection", revision=report["revision"], features=features)
    (dest/"gaps.geojson").write_text(json.dumps(collection, sort_keys=True), encoding="utf-8")
    return report["revision"]
