"""Resolve displaced windows conservatively in a detached near-LOD inspection."""
from datetime import date
import math

from regional_facade_ai import iou
import regional_facade_ai_fit as fitting


def stored_rect(wall, detail):
    """Rectified detections face the street. The opening list follows sorted endpoints."""
    x, y, width, height = detail["rectM"]
    if wall["reverseAlong"]:
        x = wall["sizeM"][0]-x-width
    return [x, y, width, height]


def nearby(rect, old):
    x, y, w, h = rect
    a, b, width, height = old
    dx, dy = x+w/2-a-width/2, y+h/2-b-height/2
    return (iou(rect, old) >= .10 and math.hypot(dx, dy) <= 1.5
            and abs(dx) <= .75*width and abs(dy) <= .6*height
            and 2/3 <= w/width <= 1.5 and 2/3 <= h/height <= 1.5)


def review(wall, detail, siblings):
    """Keep the standard fit first. A miss needs stronger support and one uncontested bay."""
    result = dict(detail, action="review")
    if detail["kind"] != "window" or detail["rectM"][2] < .7 or detail["rectM"][3] < 1:
        return result
    result["action"] = fitting.fit(wall, detail)
    if result["action"] != "unmatched":
        return result

    first, second = map(date.fromisoformat, detail["dates"])
    if (detail["iou"] < .60 or detail["minScore"] < .30 or detail["baselineM"] < 4
            or detail["sharedCoverage"] < .80 or abs((first-second).days) > 30):
        return dict(result, reason="weak-pair")

    rect = stored_rect(wall, detail)
    # Include protected openings when checking uniqueness. Never skip a protected
    # neighbor just to find a synthetic alternative.
    matches = [o for o in wall["openings"] if o["kind"] == "window"
               and nearby(rect, o.get("nearRectM", o["rectM"]))]
    if len(matches) != 1:
        return dict(result, reason="ambiguous-bay" if matches else "outside-bay")
    opening, = matches
    previous = opening["rectM"]
    if any(other is not detail and other["kind"] == "window"
           and iou(stored_rect(wall, other), previous) >= .10 for other in siblings):
        return dict(result, reason="competing-window")
    placement = [round(rect[0], 3), *rect[1:]]
    action = fitting.place_opening(wall, opening, placement, detail)
    if action != "aligned":
        return dict(result, action=action)
    x, y, w, h = rect
    a, b, width, height = previous
    return dict(result, action="repositioned", previousRectM=previous, nearRectM=placement,
                priorIoU=round(iou(previous, rect), 4),
                centerShiftM=round(math.hypot(x+w/2-a-width/2, y+h/2-b-height/2), 3))
