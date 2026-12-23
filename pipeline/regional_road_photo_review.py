"""Recheck a pinned street-photo report and export inspection paths for rendering review."""
import argparse
from collections import Counter
import gzip
import json
import logging
import math
import os
from pathlib import Path
import re

import numpy as np

from regional_road_photo_match import HEIGHTS, MODEL, decide, enough_paint, samples
from regional_road_photos import collect, publish, targets
from regional_world import digest, encoded, require
from world_grid import GRID

FRAME = {"photo", "sequence", "xy", "capturedAt", "panoramic"}
MEASUREMENTS = {"samples", "hits", "fraction", "heightM", "offsetM"}


def check_view(view, kind, model=None):
    response = view["status"] == "response"
    require(view["status"] in ("response", "low-contrast", "ambiguous-peak", "not-visible")
            and set(view) == FRAME | {"status"} | (MEASUREMENTS if response else set())
            and re.fullmatch("[0-9]+", view["photo"])
            and re.fullmatch("[A-Za-z0-9_-]+", view["sequence"])
            and len(view["xy"]) == 2 and all(math.isfinite(x) for x in view["xy"])
            and type(view["capturedAt"]) is int and type(view["panoramic"]) is bool,
            "Unexpected camera observation")
    if response:
        heights = ((2., 2.5) if view["panoramic"] else (1.45, 1.85))
        step = 8 if model == MODEL else 4
        require(type(view["hits"]) is int and type(view["samples"]) is int
                and enough_paint(kind, view["hits"], view["samples"])
                and round(view["hits"]/view["samples"], 4) == view["fraction"]
                and view["offsetM"]*step in range(-12, 13) and abs(view["offsetM"]) <= 1.5
                and view["heightM"] in (HEIGHTS[view["panoramic"]] if model == MODEL else heights),
                "Invalid response measurements")


def verify(report, rows, source):
    require(report["kind"] == "road-photo-validation" and report["schemaVersion"] == 1
            and report["inspectionOnly"] is True and report["crs"] == GRID["crs"]
            and report["revision"] == digest(encoded({k: v for k, v in report.items() if k != "revision"}))
            and report["source"] == source, "Mismatched photo report or geometry")
    model = report["metrics"].get("model")
    require(model in (None, MODEL), "Unsupported measurement model")
    if "comparison" in report["metrics"]:
        require(model == MODEL and report["metrics"]["decisions"]["calibrated"] == report["totals"]
                and isinstance(report["metrics"].get("reviewHolds"), dict), "Invalid paired review")
    cameras, counts = {}, Counter()
    for key, item in zip(sorted(rows), report["targets"], strict=True):
        row = rows[key]
        require(item["id"] == key and item["sector"] == row["sector"] and item["kind"] == row["kind"],
                "Unexpected photo target")
        views = item["views"]
        require(len({v["photo"] for v in views}) == len(views), "Duplicate camera vote")
        for view in views:
            check_view(view, row["kind"], model)
            pose = {k: view[k] for k in FRAME}
            require(cameras.setdefault(view["photo"], pose) == pose, "Conflicting camera metadata")
        decision = decide(views)
        require({k: v for k, v in item.items() if k not in ("id", "sector", "kind", "views")} == decision,
                "Photo decision drift")
        counts[item["decision"]] += 1
    require(dict(counts) == report["totals"] and len(cameras) == report["metrics"].get("analyzed", 0),
            "Unexpected photo totals")


def handoff(rows, report):
    """Give PE corroborated paths and keep proposed adjustments in a separate queue."""
    supported, shifts = [], []
    holds = report["metrics"].get("reviewHolds", {})
    for item in report["targets"]:
        if item["id"] in holds or item["decision"] not in ("corroborated", "offset-review"):
            continue
        row = rows[item["id"]]
        record = {k: row[k] for k in ("id", "sector", "kind", "color", "boundarySplit", "replaces") if k in row}
        record["photos"] = [v["photo"] for v in item["views"] if v["status"] == "response"]
        if item["decision"] == "corroborated":
            supported.append(dict(record, pathsXY=row["pathsXY"]))
        else:
            _, _, normal = samples(row)
            delta = normal*item["suggestedOffsetM"]
            proposed = [(np.asarray(path)+delta).round(3).tolist() for path in row["pathsXY"]]
            shifts.append(dict(record, deltaXY=delta.round(3).tolist(), proposedPathsXY=proposed))
    result = dict(kind="road-photo-handoff", schemaVersion=1, inspectionOnly=True, crs=GRID["crs"],
                  reportRevision=report["revision"], source=report["source"],
                  corroborated=supported, correctionsForReview=shifts)
    result["revision"] = digest(encoded(result))
    return result


def follow_up(rows, report, token, limit, out):
    """Seek independent support for single-source targets in a verified report."""
    require("comparison" not in report["metrics"], "Use the paired benchmark to extend a comparison")
    views = {t["id"]: t["views"].copy() for t in report["targets"]}
    focus = {t["id"]: rows[t["id"]] for t in report["targets"] if t["decision"] == "single-source"}
    model = report["metrics"].get("model")
    metrics, extra = collect(focus, token, limit, prior=views, model=model)
    require(metrics.get("model") == model, "Mixed measurement models")
    for key, observations in extra.items():
        views[key].extend(observations)
    combined = dict(model=model, analyzed=report["metrics"].get("analyzed", 0)+metrics.get("analyzed", 0),
                    priorRevision=report["revision"], prior=report["metrics"], followUp=metrics)
    publish(rows, report["source"], combined, views, out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("refined", "corridors", "report", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    parser.add_argument("--follow-up", type=int, metavar="LIMIT",
                        help="Acquire additional views for single-source targets and write a new report")
    args = parser.parse_args()
    rows, source = targets(args.refined, args.corridors)
    with (gzip.open(args.report, "rb") if args.report.suffix == ".gz" else args.report.open("rb")) as fh:
        report = json.load(fh)
    verify(report, rows, source)
    if args.follow_up is not None:
        follow_up(rows, report, os.environ.get("MAPILLARY_ACCESS_TOKEN"), args.follow_up, args.out/"report.json")
        return
    result = handoff(rows, report)
    args.out.mkdir(parents=True)
    (args.out/"report.json").write_bytes(encoded(report))
    (args.out/"pe.json").write_bytes(encoded(result))
    logging.info("Verified %d targets and %s", len(rows), report["totals"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
