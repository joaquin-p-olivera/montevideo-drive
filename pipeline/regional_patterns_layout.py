"""Lay out inspection-only PBR panels in a local frame with an estimated scale."""
from statistics import median

import numpy as np

from regional_patterns import center, repeated
from regional_pbr_utilities import overlaps


def scale_for(rects, rows):
    """Estimate metres per pixel from repeat pitch, or an assumed window height."""
    height = median(box[3] for box in rects)
    centers = sorted(median(center(rects[i], 1) for i in row) for row in rows if len(row) >= 2)
    pitches = [delta for delta in np.diff(centers) if 1.2 < delta/height < 2.9]
    if pitches:
        return float(3.2/median(pitches)), "assumed-floor-pitch"
    return float(1.55/height), "assumed-window-height"


def metric(rect, scale, height):
    x, y, w, h = rect
    return [round(v, 3) for v in (x*scale, height-(y+h)*scale, w*scale, h*scale)]


def clearance(rect, slots, width, height):
    x, y, w, h = rect
    pad = .18
    return (min(x, width-x-w) >= .10 and y >= 0 and y+h <= height-.12
            and not any(overlaps((x-pad, y-pad, w+2*pad, h+2*pad), slot) for slot in slots))


def layout(record, identifier):
    pattern = repeated(record)
    wins = pattern["windows"]
    rows, columns = pattern["rows"], pattern["columns"]
    if len(wins) < 2:
        return None
    rects = [obj["rect"] for obj in wins]
    scale, reference = scale_for(rects, rows)
    width, height = [round(v*scale, 3) for v in record["size"]]
    if not (2 < width < 60 and 2 < height < 80):
        return None
    slots, openings = [], []

    def add(kind, rect, status, views):
        if not clearance(rect, slots, width, height):
            return False
        openings.append({"rectM": rect, "nearRectM": rect, "kind": kind, "status": status, "views": views})
        slots.append(rect)
        return True

    for hit in pattern["features"]:
        if hit["kind"] == "door" and len(hit["views"]) == 2:
            x, y, w, h = metric(hit["rect"], scale, height)
            if 0 <= y < .42 and .65 < w < 2.4 and 1.8 <= y+h < 3.9:
                add("door", [x, 0., w, round(h+y, 3)], "detected", hit["views"])

    # Snap small differences only. Never promote an isolated hit into a repeated bay.
    used = {}
    for i in sorted(range(len(wins)), key=lambda j: (-len(wins[j]["views"]), -wins[j]["score"])):
        group = next(g for g in rows if i in g)
        col = next(g for g in columns if i in g)
        if max(len(group), len(col)) < 2:
            continue
        box = rects[i].copy()
        for axis, peers in enumerate((col, group)):
            if len(peers) < 2:
                continue
            pos = median(center(rects[j], axis) for j in peers)
            span = median(rects[j][axis+2] for j in peers)
            if abs(center(box, axis)-pos) < span*.2 and abs(box[axis+2]-span) < span*.25:
                box[axis], box[axis+2] = pos-span/2, span
        x, y, w, h = metric(box, scale, height)
        if .42 <= w <= 3.8 and .55 <= h <= 3.25 and y >= .18:
            used[i] = len(openings)
            status = "texture-repeat" if "seeds" in wins[i] else "detected"
            if not add("window", [x, y, w, h], status, wins[i]["views"]):
                del used[i]
            elif status == "texture-repeat":
                openings[-1].update(seeds=wins[i]["seeds"], minCorrelation=wins[i]["minCorrelation"])

    courses = [[used[i] for i in row if i in used] for row in rows]
    courses = [row for row in courses if len(row) >= 2]
    if not courses:
        return None
    # Short guards on individual windows are ambiguous. Require a shared rail
    # and either support from both frames of the same photo or a high-scoring full-view hit.
    rails = []
    bands = [hit for hit in pattern["features"] if hit["kind"] == "balcony"]
    for hit in sorted(bands, key=lambda b: (b["rect"][3], -b["score"])):
        x, y, w, h = metric(hit["rect"], scale, height)
        if not 1 < w < 16 or not .45 < h < 2.4:
            continue
        for row in courses:
            aligned = [i for i in row if x <= center(slots[i], 0) <= x+w
                       and y-.15 <= slots[i][1] <= y+h]
            if len(aligned) < 2:
                continue
            level = round(min(slots[i][1] for i in aligned), 3)
            corroborated = "full" in hit["views"] and (hit["score"] >= .4 or len(hit["views"]) == 2)
            for other in bands:
                if other is hit or "full" not in other["views"] or "crop" not in hit["views"]:
                    continue
                u, v, span, extent = metric(other["rect"], scale, height)
                shared = min(x+w, u+span)-max(x, u)
                if shared > .7*max(w, span) and v-.15 <= level <= v+extent:
                    corroborated = True
            if not corroborated:
                continue
            left = max(.04, min(x, min(slots[i][0] for i in aligned)-.10))
            right = min(width-.04, max(x+w, max(slots[i][0]+slots[i][2] for i in aligned)+.10))
            slab = [left, level-.17, right-left, .17]
            if level < .35 or any(overlaps(slab, slot) for i, slot in enumerate(slots) if i not in aligned):
                continue
            if any(overlaps([left, level-.17, right-left, 1.26],
                            [r["x"], r["level"]-.17, r["span"], 1.26]) for r in rails):
                continue
            rails.append({"x": round(left, 3), "level": level, "span": round(right-left, 3),
                          "openings": aligned, "depthM": .84, "depthSource": "assumed"})
            break

    gaps = []
    for box in pattern["gaps"]:
        rect = metric(box, scale, height)
        if clearance(rect, slots, width, height):
            gaps.append(rect)
    tint = record["tintSRGB"] or [.72, .70, .64]
    return {"wallId": identifier, "buildingId": identifier, "source": record["file"],
            "sourceDigest": record["sha256"], "baseLocal": [0., 0., 0.], "right": [1., 0., 0.],
            "reverseAlong": False, "sizeM": [width, height], "scaleSource": reference,
            "metresPerPixel": scale, "material": "plaster", "tintSRGB": tint,
            "openings": openings, "repeatedRows": courses, "balconies": rails,
            "reviewOnlyGapsM": gaps, "ranges": {}, "architecture": {"profile": "neutral",
            "accentSRGB": [.23, .24, .24], "corniceCourses": 2, "balustrade": "iron"}}
