"""Map catalog screening results to street sectors without importing any images."""
from collections import Counter
from pathlib import Path
import argparse

from regional_adaptive_sources import LABELS
from regional_campaign import atomic, seal
from regional_completion_sources import verified
from regional_mapillary import INVERSE
from regional_world import index_of, require, tile_bounds


COLORS = {"verifyPoseAndRights": "#227669", "referenceOnly": "#4177b6", "verifyLicense": "#d48b23",
          "incomplete": "#995196", "noMatch": "#777777"}


def screen(row):
    """Require both hints on the same record and leave camera calibration unverified."""
    candidates, labeled, references = [], 0, 0
    complete = True
    for provider in ("commons", "panoramax"):
        report = row[provider]
        complete &= report["status"] == "ok"
        for item in report.get("references", []):
            references += 1
            if item["licenseLabel"] in LABELS:
                labeled += 1
                if item["headingTag"]:
                    candidates.append(dict(provider=provider, id=item["id"], licenseLabel=item["licenseLabel"]))
    if candidates:
        action = "verifyPoseAndRights"
    elif labeled:
        action = "referenceOnly"
    elif references:
        action = "verifyLicense"
    else:
        action = "noMatch" if complete else "incomplete"
    return dict(action=action, complete=complete, references=references, labeled=labeled, candidates=candidates)


def publish(gaps, catalog, out):
    ids = {z["sector"] for z in gaps["zones"]}
    require(catalog["kind"] == "catalog-review" and catalog["reviewOnly"] is True
            and catalog["gaps"] == gaps["revision"] and ids == catalog["sectors"].keys()
            and len(ids) == len(gaps["zones"]), "Different street catalog")
    features, records, counts = [], {}, Counter()
    for zone in gaps["zones"]:
        sid = zone["sector"]
        result = screen(catalog["sectors"][sid])
        action = result["action"]
        counts[action] += 1
        w, s, e, n = tile_bounds(*index_of(sid))
        ring = [list(INVERSE.transform(x,y)) for x,y in ((w,s), (e,s), (e,n), (w,n), (w,s))]
        walls = sum(len(ids) for ids in zone["walls"].values())
        records[sid] = dict(result, walls=walls)
        properties = dict(sector=sid, walls=walls, action=action, complete=result["complete"],
                          references=result["references"], labeled=result["labeled"],
                          withDirectionAndLabel=len(result["candidates"]), fill=COLORS[action])
        features.append(dict(type="Feature", id=sid, geometry=dict(type="Polygon", coordinates=[ring]),
                             properties=properties))
    report = seal(dict(kind="street-source-screen", reviewOnly=True, catalog=catalog["revision"],
                       gaps=gaps["revision"], totals=dict(counts), sectors=records))
    atomic(out/"screen.json", report)
    atomic(out/"screen.geojson", dict(type="FeatureCollection", features=features, screen=report["revision"],
           attribution="Wikimedia Commons, Panoramax and Mapillary contributors. Metadata review only."))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    publish(verified(args.seed/"complementary.json"), verified(args.out/"catalog.json"), args.out)
