"""Map neural detections to reviewed facade segments and fuse independent views."""
import argparse
from collections import Counter, defaultdict
from itertools import combinations
import logging
import math
import os
from pathlib import Path

import numpy as np

from regional_facade_ai_model import Detector, MIN_SCORE, MODEL, PROMPTS, REVISION
from regional_pbr_survey import SCALE, frames, projection
from regional_world import GRID, digest, encoded, read, require

LIMITS = {
    # min/max width, height and sill in metres
    "window": (.38, 3.6, .45, 3.1, .45, 12),
    "door": (.60, 2.2, 1.65, 3.7, 0, .55),
    "balcony": (1.0, 7.8, .55, 3.6, 1.9, 12),
    "shopfront": (1.3, 8., 1.6, 5., 0, 1.0),
    "condenser": (.45, 1.6, .30, 1.2, 1.8, 12),
}


def iou(a, b):
    x,y,w,h = a
    u,v,s,t = b
    area = max(0, min(x+w,u+s)-max(x,u))*max(0, min(y+h,v+t)-max(y,v))
    return area/(w*h+s*t-area)


def plausible(kind, rect):
    _,y,w,h = rect
    left,right,low,high,bottom,top = LIMITS[kind]
    return left <= w <= right and low <= h <= high and bottom <= y <= top


def map_boxes(mapped, detections):
    """Estimate visible box coverage using the wall-to-image Jacobian at each grid cell."""
    uv, valid = mapped
    j,i = np.nonzero(valid)
    u,v = uv[j,i].T
    dy,dx = (g[j,i] for g in np.gradient(uv,axis=(0,1)))
    area = np.abs(dx[:,0]*dy[:,1]-dx[:,1]*dy[:,0])
    for index,(kind,score,(x0,y0,x1,y1)) in enumerate(detections):
        if score < MIN_SCORE[kind] or x1 <= x0 or y1 <= y0:
            continue
        inside = (u >= x0) & (u < x1) & (v >= y0) & (v < y1)
        if inside.sum() < 48:
            continue
        coverage = float(area[inside].sum()/((x1-x0)*(y1-y0)))
        if not .70 <= coverage <= 1.15:
            continue
        # Quantiles suppress stretched corners of oblique image boxes.
        x,y = np.percentile([i[inside],j[inside]], [2,98], axis=1).T
        rect = [float(n/SCALE) for n in (x[0],y[0],x[1]-x[0]+1,y[1]-y[0]+1)]
        if plausible(kind, rect):
            yield index, {"kind":kind, "score":round(score,4), "coverage":round(min(coverage,1.),4),
                          "rectM":[round(n,3) for n in rect]}


def assign(mapped, detections):
    """A detection can vote on only one segment. Drop ambiguous depth ties and duplicate queries."""
    choices = defaultdict(list)
    for wid, patch in mapped.items():
        for index, hit in map_boxes(patch, detections):
            choices[index].append((wid,hit))
    result = defaultdict(list)
    for index in sorted(choices, key=lambda i:-detections[i][1]):
        options = sorted(choices[index],key=lambda pair:-pair[1]["coverage"])
        wid, hit = options[0]
        if len(options)>1 and hit["coverage"]-options[1][1]["coverage"] < .15:
            continue
        if any(iou(hit["rectM"], old["rectM"]) > .55 for old in result[wid]):
            continue
        result[wid].append(hit)
    return result


def independent(a,b):
    return (a["id"] != b["id"] and math.dist(a["xy"], b["xy"]) >= 2
            and abs((a["date"]-b["date"]).days) <= 90)


def consensus(views):
    """One pair per object, with one use of each source query and metric nonmaximum suppression."""
    options = []
    for a,b in combinations(sorted(views,key=lambda v:v["id"]),2):
        if not independent(a,b):
            continue
        for i,left in enumerate(a["hits"]):
            for j,right in enumerate(b["hits"]):
                kind = left["kind"]
                if kind != right["kind"]:
                    continue
                overlap = iou(left["rectM"], right["rectM"])
                if overlap < .45:
                    continue
                rect = [round((x+y)/2,3) for x,y in zip(left["rectM"],right["rectM"])]
                score = min(left["score"],right["score"])
                vote = {"kind":kind, "status":"candidate", "rectM":rect, "minScore":score,
                        "iou":round(overlap,4), "imageIds":[a["id"],b["id"]],
                        "dates":[str(a["date"]),str(b["date"])],
                        "baselineM":round(math.dist(a["xy"], b["xy"]),3)}
                options.append((overlap*score, (a["id"],i), (b["id"],j), vote))
    used, accepted = set(), []
    for _,one,two,vote in sorted(options,key=lambda pair:-pair[0]):
        if one in used or two in used:
            continue
        if any(iou(vote["rectM"],other["rectM"]) > .35 for other in accepted):
            continue
        used.update([one,two])
        accepted.append(vote)
    return accepted


def measure(root, lab, observations, token, detector):
    stats, raw, projected = Counter(), Counter(), Counter()
    views = defaultdict(list)
    for key,cam,image,sources,walls,obstacles in frames(root,lab,observations,token,stats):
        mapped = {}
        for wid in sources:
            patch = projection(cam,walls[wid],obstacles)
            if patch is not None:
                mapped[wid] = patch
        if not mapped:
            continue
        # The detector sees the entire photo just once, even at parcel boundaries.
        detections = detector(image)
        stats["inferences"] += 1
        raw.update(kind for kind,_,_ in detections)
        matches = assign(mapped, detections)
        for wid in mapped:
            projected.update(hit["kind"] for hit in matches[wid])
            views[wid].append({"id":key,"date":sources[wid],"xy":cam.c[:2],"hits":matches[wid]})
        if stats["inferences"] % 10 == 0:
            logging.info("Analyzed %d images", stats["inferences"])
    require(stats["inferences"] and raw, "No usable neural detections")
    return summarize(lab, observations, views, stats, raw, projected)


def summarize(lab, observations, views, stats, raw, projected, **metadata):
    stats["wallsSampled"] = len(views)
    stats["wallsWithIndependentViews"] = sum(any(independent(a,b) for a,b in combinations(group,2))
                                            for group in views.values())
    rows = {wid:items for wid,group in sorted(views.items()) if (items:=consensus(group))}
    counts = Counter(c["kind"] for row in rows.values() for c in row)
    report = {"kind":"regional-facade-ai", "schemaVersion":1, "crs":GRID["crs"], "labRevision":lab["revision"],
              "worldRevision":lab["worldRevision"], "observationRevision":observations["revision"],
              "model":MODEL,"modelRevision":REVISION,"prompts":PROMPTS,"minScore":MIN_SCORE,
              "frame":"metres right and up from baseLocal", "candidates":rows, **metadata,
              "stats":{**stats,"rawQueries":dict(raw),"mappedVotes":dict(projected),
                       "consensus":dict(counts),"wallsWithConsensus":len(rows)}}
    report["revision"] = digest(encoded(report))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("world","lab","observations","model","out"):
        parser.add_argument("--"+key, type=Path, required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    token = os.environ.pop("MAPILLARY_ACCESS_TOKEN")
    require(token, "Mapillary token missing")
    result = measure(args.world, read(args.lab), read(args.observations), token, Detector(args.model))
    with args.out.open("xb") as output:
        output.write(encoded(result))
    logging.info("Neural survey %s", result["stats"])
