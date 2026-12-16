"""Conservative single-photo pattern proposals. Coordinates are top-down panel pixels."""
from statistics import median

from regional_facade_ai import iou
from regional_facade_ai_model import MIN_SCORE, PROMPTS, REVISION
from regional_world import digest, encoded, require


def validate(report, inputs):
    body = {k: v for k, v in report.items() if k != "revision"}
    require(report["revision"] == digest(encoded(body)) and report["method"] == "panel-survey-v1"
            and report["modelRevision"] == REVISION and report["prompts"] == PROMPTS
            and report["minScore"] == MIN_SCORE and report["inputRevision"] == digest(encoded(inputs))
            and len(report["records"]) == len(inputs), "Stale panel survey")
    for sample, rec in zip(inputs, report["records"]):
        require(sample["file"] == rec["file"] and sample["size"] == rec["size"]
                and rec["sha256"] in (sample["sha256"], sample.get("alternateSha256"))
                and rec["sha256"], "Mismatched panel source")
        width, height = rec["size"]
        tint = rec["tintSRGB"]
        require(tint is None or (len(tint) == 3 and all(0 <= c <= 1 for c in tint)), "Invalid tint")
        seeds = [obj["rect"] for obj in candidates(rec["detections"]) if obj["kind"] == "window"]
        for match in rec["matches"]:
            x, y, w, h = match["rect"]
            i, j = match["seeds"]
            require(0 <= i < len(seeds) and 0 <= j < len(seeds) and i != j and iou(seeds[i], seeds[j]) < .1
                    and .72 <= match["minCorrelation"] <= 1 and min(x, y) >= 0 and min(w, h) > 0
                    and x+w <= width+1 and y+h <= height+1, "Invalid template proposal")
        for hit in rec["detections"]:
            x, y, r, b = hit["xyxy"]
            require(hit["view"] in ("crop", "full") and hit["kind"] in MIN_SCORE
                    and MIN_SCORE[hit["kind"]] <= hit["score"] <= 1
                    and 0 <= x < r <= width and 0 <= y < b <= height, "Invalid panel detection")


def candidates(detections):
    """Associate crops only once. Keep full-frame boxes as the primary source."""
    result = []
    for view in ("full", "crop"):
        hits = sorted((h for h in detections if h["view"] == view), key=lambda h: -h["score"])
        for hit in hits:
            x, y, r, b = hit["xyxy"]
            rect = [x, y, r-x, b-y]
            matches = [(iou(rect, old["rect"]), i) for i, old in enumerate(result)
                       if hit["kind"] == old["kind"]]
            overlap, index = max(matches, default=(0, None))
            if overlap >= .45:
                old = result[index]
                if view not in old["views"]:
                    old["views"].append(view)
                    old["rect"] = [(a+b)/2 for a, b in zip(rect, old["rect"])]
                continue
            result.append({"kind": hit["kind"], "rect": rect, "score": hit["score"], "views": [view]})
    return result


def center(box, axis):
    return box[axis] + box[axis+2]/2


def clusters(rects, axis):
    """Avoid transitive chaining. Centers and extents must agree with the group median."""
    groups = []
    for i in sorted(range(len(rects)), key=lambda j: center(rects[j], axis)):
        pos = center(rects[i], axis)
        extent = rects[i][axis+2]
        for group in groups:
            scale = median(rects[j][axis+2] for j in group)
            mid = median(center(rects[j], axis) for j in group)
            if .52 <= extent/scale <= 1.92 and abs(pos-mid) <= .38*min(extent, scale):
                group.append(i)
                break
        else:
            groups.append([i])
    return groups


def interpolate(rects, rows, columns):
    """Only interior gaps with support on both axes. Never extrapolate a floor."""
    missing = []
    for row in rows:
        if len(row) < 2:
            continue
        for col in columns:
            if len(col) < 2 or set(col).intersection(row):
                continue
            cx = median(center(rects[i], 0) for i in col)
            cy = median(center(rects[i], 1) for i in row)
            w = median(rects[i][2] for i in col)
            h = median(rects[i][3] for i in row)
            def bracket(indices, axis, point, span):
                offsets = [(center(rects[i], axis)-point)/span for i in indices]
                left = min((-d for d in offsets if d < 0), default=99)
                right = min((d for d in offsets if d > 0), default=99)
                return 1.05 <= min(left, right) and max(left, right) < 3 and abs(left-right) < .33
            if not (bracket(row, 0, cx, w) or bracket(col, 1, cy, h)):
                continue
            rect = [cx-w/2, cy-h/2, w, h]
            if .35 < w/h < 2 and not any(iou(rect, other) > 0 for other in rects+missing):
                missing.append(rect)
    return missing


def repeated(record):
    """Window grids in pixels. Neither labels nor an estimated floor count enter the fit."""
    features = candidates(record["detections"])
    wins = [hit for hit in features if hit["kind"] == "window"
            and .24 < hit["rect"][2]/hit["rect"][3] < 2.5]
    # The template may resemble a door or a storefront. Preserve ambiguity.
    protected = [f["rect"] for f in features if f["kind"] in ("door", "shopfront")]
    for match in record["matches"]:
        if not any(iou(match["rect"], box) >= .25 for box in protected):
            wins.append({**match, "kind": "window", "views": ["template"], "score": 0.})
    boxes = [hit["rect"] for hit in wins]
    rows, cols = clusters(boxes, 1), clusters(boxes, 0)
    anchors = {i for group in rows+cols if len(group) >= 2 for i in group}
    supported = [hit for i, hit in enumerate(wins) if i in anchors and
                 ("full" in hit["views"] or any(i in g and len(g) >= 3 for g in rows+cols)
                  or all(any(i in g and len(g) >= 2 for g in groups) for groups in (rows, cols)))]
    boxes = [hit["rect"] for hit in supported]
    rows, cols = clusters(boxes, 1), clusters(boxes, 0)
    return {"features": features, "windows": supported, "rows": rows, "columns": cols,
            "gaps": interpolate(boxes, rows, cols)}
