"""Remeasure exactly the pinned camera assignments with two road-paint detectors."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
import logging
import math
import os
from pathlib import Path

from regional_road_photo_match import MODEL, decide, grid_camera, match, samples
from regional_road_photo_review import FRAME, check_view, verify
from regional_road_photos import RoadPlane, collect as acquire, publish, targets
from regional_world import digest, encoded, require

TESTS = ("legacy", "calibrated", "translated")


def assignments(report):
    jobs = {}
    for target in report["targets"]:
        for view in target["views"]:
            camera = {k: view[k] for k in FRAME}
            jobs.setdefault(view["photo"], (camera, []))[1].append(target["id"])
    return jobs


def measure(camera, keys, rows, traces, token):
    """Use one decoded image for both models. Recover the recorded position to the millimetre."""
    import regional_mapillary as api
    lon, lat = api.INVERSE.transform(*camera["xy"])
    frame = dict(id=camera["photo"], is_pano=camera["panoramic"],
                 computed_geometry={"coordinates": [lon, lat]})
    download = api.download(frame, token)
    if isinstance(download, str):
        return None
    meta, rgb = download
    if not meta.get("computed_rotation"):
        return None
    cls = api.Panorama if camera["panoramic"] else api.photos.Camera
    original = cls(meta, (0, 0), RoadPlane(), api.PROJECT, rgb.shape[1], rgb.shape[0])
    original.panoramic = camera["panoramic"]
    adjusted = grid_camera(original, api.PROJECT, lon, lat)
    results = {}
    for key in keys:
        trace = traces[key]
        xy, groups, normal = trace
        # Deliberately displace the entire marking outside the search range.
        sign = 1 if int(digest(encoded(key))[-1], 16) % 2 else -1
        shifted = (xy+sign*5.5*normal, groups, normal)
        row = rows[key]
        results[key] = dict(legacy=match(row, original, rgb, trace),
                            calibrated=match(row, adjusted, rgb, trace, fine=True),
                            translated=match(row, adjusted, rgb, shifted, fine=True))
    return results


def collect(report, rows, token, limit):
    jobs = assignments(report)
    require(token and 0 < len(jobs) <= limit <= 4000, "Insufficient budget or missing access")
    traces = {key: samples(rows[key]) for _, keys in jobs.values() for key in keys}

    def task(photo):
        return measure(*jobs[photo], rows, traces, token)

    data = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        for i, (photo, result) in enumerate(zip(jobs, pool.map(task, jobs)), 1):
            data[photo] = result
            if i % 100 == 0:
                logging.info("Remeasured %d of %d photographs", i, len(jobs))
    require(any(data.values()), "No usable photographs")
    benchmark = dict(model=MODEL, baseline=report["revision"], data=data)
    benchmark["revision"] = digest(encoded(benchmark))
    return benchmark


def review_holds(outcomes, original, calibrated):
    """Withhold a proposed path when a control also passes or models disagree."""
    proposals = ("corroborated", "offset-review")
    if outcomes["calibrated"] not in proposals:
        return []
    reasons = []
    if outcomes["translated"] in proposals:
        reasons.append("translated-control")
    offsets = [view["offsetM"] for view in original+calibrated if view["status"] == "response"]
    if max(offsets)-min(offsets) > .5 or (
            outcomes["legacy"] in proposals and outcomes["legacy"] != outcomes["calibrated"]):
        reasons.append("detector-disagreement")
    return reasons


def compare(report, benchmark):
    """Pair on photo AND target. Do not substitute historical responses for missing frames."""
    jobs = assignments(report)
    require(benchmark["model"] == MODEL and benchmark["baseline"] == report["revision"]
            and benchmark["revision"] == digest(encoded({k: v for k, v in benchmark.items() if k != "revision"}))
            and jobs.keys() == benchmark["data"].keys(), "Mismatched photo benchmark")
    kinds = {target["id"]: target["kind"] for target in report["targets"]}
    views = {test: defaultdict(list) for test in TESTS}
    analyzed = 0
    for photo, (camera, keys) in jobs.items():
        result = benchmark["data"][photo]
        if result is None:
            continue
        analyzed += 1
        require(result.keys() == set(keys), "Changed target assignments")
        for key in keys:
            require(result[key].keys() == set(TESTS), "Missing paired measurement")
            for test, measurement in result[key].items():
                require(not FRAME.intersection(measurement), "Unexpected camera override")
                view = dict(camera, **measurement)
                check_view(view, kinds[key], None if test == "legacy" else MODEL)
                views[test][key].append(view)
    require(analyzed, "No paired measurements")
    counts = {test: Counter() for test in TESTS}
    changes = Counter()
    holds = {}
    drift = 0
    for target in report["targets"]:
        key = target["id"]
        outcomes = {test: decide(views[test][key])["decision"] for test in TESTS}
        reasons = review_holds(outcomes, views["legacy"][key], views["calibrated"][key])
        if reasons:
            holds[key] = reasons
        for test, decision in outcomes.items():
            counts[test][decision] += 1
        changes[outcomes["legacy"]+" to "+outcomes["calibrated"]] += 1
        drift += outcomes["legacy"] != target["decision"]
    metrics = dict(model=MODEL, analyzed=analyzed, unavailable=len(jobs)-analyzed,
                   baseline=report["revision"], comparison=benchmark["revision"],
                   decisions=counts, transitions=changes, historicalDecisionChanges=drift, reviewHolds=holds)
    return metrics, views["calibrated"]


def additional(frame, keys, rows, traces, token, model):
    require(model == MODEL, "Unexpected follow-up model")
    camera = dict(photo=frame["id"], sequence=frame["sequence"], xy=[round(c, 3) for c in frame["xy"]],
                  capturedAt=frame["captured_at"], panoramic=bool(frame["is_pano"]))
    measurements = measure(camera, keys, rows, traces, token)
    if measurements is None:
        return "unavailable"
    return {key: dict(camera=camera, measurements=measurements[key]) for key in keys}


def extend(report, rows, benchmark, metrics, views, extra=None, limit=None):
    """Use the calibrated first pass to select targets. Apply both models to every new view."""
    focus = {key: rows[key] for key in rows if decide(views.get(key, []))["decision"] == "single-source"}
    if extra is None:
        # Also exclude unavailable IDs when refreshing an incomplete first pass.
        prior = {key: items.copy() for key, items in views.items()}
        prior[None] = [{"photo": k} for k, result in benchmark["data"].items() if result is None]
        stats, observations = acquire(focus, os.environ.get("MAPILLARY_ACCESS_TOKEN"), limit,
                                      prior=prior, observer=additional)
        extra = dict(parent=benchmark["revision"], metrics=stats, observations=observations)
        extra["revision"] = digest(encoded(extra))
    require(extra["parent"] == benchmark["revision"]
            and extra["revision"] == digest(encoded({k: v for k, v in extra.items() if k != "revision"})),
            "Mismatched additional evidence")
    data = benchmark["data"].copy()
    cameras = {}
    expanded = []
    require(extra["observations"].keys() <= focus.keys(), "Unexpected additional target")
    for item in report["targets"]:
        key = item["id"]
        frames = item["views"].copy()
        for new in extra["observations"].get(key, []):
            camera = new["camera"]
            photo = camera["photo"]
            require(camera.keys() == FRAME and photo not in benchmark["data"]
                    and cameras.setdefault(photo, camera) == camera and key not in data.setdefault(photo, {}),
                    "Repeated or inconsistent additional photo")
            require(any(v["status"] == "response" and v["sequence"] != camera["sequence"]
                        and math.dist(v["xy"], camera["xy"]) >= 4 for v in views[key]),
                    "No independent observation")
            frames.append(camera)
            data[photo][key] = new["measurements"]
        expanded.append(dict(item, views=frames))
    require(len(cameras) == extra["metrics"].get("analyzed", 0), "Invalid additional camera count")
    combined = dict(model=MODEL, baseline=report["revision"], data=data)
    combined["revision"] = digest(encoded(combined))
    result, observations = compare(dict(report, targets=expanded), combined)
    result.update(firstPass=metrics, additional=extra["metrics"], additionalRevision=extra["revision"])
    return result, observations, extra


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("refined", "corridors", "report", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--limit", type=int)
    mode.add_argument("--comparison", type=Path)
    follow = parser.add_mutually_exclusive_group()
    follow.add_argument("--follow-up", type=int)
    follow.add_argument("--additional", type=Path)
    args = parser.parse_args()
    require(args.comparison or (args.follow_up is None and not args.additional),
            "Additional observations require the pinned comparison")
    rows, source = targets(args.refined, args.corridors)
    with gzip.open(args.report, "rb") as fh:
        report = json.load(fh)
    verify(report, rows, source)
    if args.comparison:
        with gzip.open(args.comparison, "rb") as fh:
            benchmark = json.load(fh)
    else:
        benchmark = collect(report, rows, os.environ.get("MAPILLARY_ACCESS_TOKEN"), args.limit)
    metrics, views = compare(report, benchmark)
    extra = None
    if args.additional:
        with gzip.open(args.additional, "rb") as fh:
            extra = json.load(fh)
    if args.additional or args.follow_up is not None:
        metrics, views, extra = extend(report, rows, benchmark, metrics, views, extra, args.follow_up)
    publish(rows, source, metrics, views, args.out/"report.json")
    if extra:
        (args.out/"additional.json").write_bytes(encoded(extra))
    (args.out/"comparison.json").write_bytes(encoded(benchmark))


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
