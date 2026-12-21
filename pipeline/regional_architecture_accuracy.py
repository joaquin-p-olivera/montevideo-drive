"""Measure localization errors in an explicit image or wall reference frame."""
from collections import defaultdict
import math
from statistics import median

import regional_architecture_benchmark as benchmark
from regional_facade_ai import iou
from regional_world import read, require


def valid(rect):
    return (len(rect) == 4 and all(type(v) in (int, float) and math.isfinite(v) for v in rect)
            and min(rect[2:]) > 0)


def error(prediction, reference):
    """Both rectangles are [left, bottom or top, width, height] in the same frame."""
    require(valid(prediction) and valid(reference), "Invalid rectangle")
    x, y, w, h = prediction
    a, b, width, height = reference
    center = math.hypot(x+w/2-a-width/2, y+h/2-b-height/2)
    return dict(iou=round(iou(prediction, reference), 6), center=round(center, 6),
                width=round(abs(w-width), 6), height=round(abs(h-height), 6))


def match(predictions, references):
    """Single-use, same-class reference boxes in caller-supplied priority order."""
    available = list(enumerate(references))
    result = []
    for i, box in enumerate(predictions):
        require(valid(box), "Invalid prediction")
        if not available:
            break
        j, target = max(available, key=lambda pair: iou(box, pair[1]))
        if iou(box, target) >= .5:
            available.remove((j, target))
            result.append(dict(prediction=i, reference=j, **error(box, target)))
    return result


def summarize(predicted, expected, matches, unit):
    hits = len(matches)
    return dict(unit=unit, predicted=predicted, references=expected, matched=hits,
                precision=round(hits/predicted, 5) if predicted else None,
                recall=round(hits/expected, 5) if expected else None,
                matchedMedian={k: round(median(m[k] for m in matches), 6) if hits else None
                               for k in ("iou", "center", "width", "height")})


def image_controls():
    """Measure the detector on labeled development photos in original image pixels."""
    report = read(benchmark.REPLAY)
    checked = benchmark.evaluate(report)
    pairs = defaultdict(list)
    for sample, row in zip(benchmark.catalog(), report["records"], strict=True):
        if "boxes" not in sample:
            continue
        targets, predictions = benchmark.projected_boxes(sample, row["detections"])
        for kind in checked["details"]:
            boxes = [list(map(float, (x, y, r-x, b-y))) for label, _, (x,y,r,b) in sorted(predictions, key=lambda p: -p[1])
                     if label == kind]
            pairs[kind].extend(match(boxes, targets.get(kind, [])))
    scores = {}
    for kind, counts in checked["details"].items():
        hits = counts["tp"]
        require(len(pairs[kind]) == hits, "Image control matching drift")
        scores[kind] = summarize(hits+counts["fp"], hits+counts["fn"], pairs[kind], "px")
    return dict(predictions=report["revision"], labels=checked["labels"],
                annotatedPhotos=sum("boxes" in p for p in benchmark.catalog()), scores=scores)


def survey_scores(walls, survey, index_revision):
    """An external survey must enumerate every window in each submitted span."""
    if survey is None:
        return None
    require(survey["indexRevision"] == index_revision and survey["method"] == "field-survey"
            and survey["frame"] == "sorted-endpoints-up-m" and survey["surveyId"].strip()
            and survey["walls"], "Expected an independent field survey")
    seen, scores = set(), {}
    for sample in survey["walls"]:
        key = sample["wallId"]
        require(key in walls and key not in seen and sample["complete"] is True, "Unknown or partial span")
        seen.add(key)
        wall = walls[key]
        width, height = wall["sizeM"]
        targets = sample["windows"]
        require(wall["buildingId"] == sample["buildingId"] and wall["endpoints"] == sample["endpoints"]
                and isinstance(targets, list) and all(valid(box) for box in targets)
                and all(min(x,y) >= 0 and x+w <= width and y+h <= height for x,y,w,h in targets)
                and len(set(map(tuple, targets))) == len(targets), "Incompatible survey geometry")
        windows = [o for o in wall["openings"] if o["kind"] == "window"]
        scores[key] = {}
        for level in ("before", "after"):
            boxes = [o.get("nearRectM", o["rectM"]) if level == "after" else o["rectM"] for o in windows]
            scores[key][level] = summarize(len(boxes), len(targets), match(boxes, targets), "m")
    return dict(surveyId=survey["surveyId"], scores=scores)
