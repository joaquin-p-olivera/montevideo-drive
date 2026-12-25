"""Compact close-range plans for measured street walls with flat distance meshes."""
from base64 import b64encode
from collections import Counter
from pathlib import Path
import struct

import numpy as np

from regional_pbr import conflicts
from regional_pbr_context import verify
from regional_world import encoded, read, require


# Wire order shared with web/src/corridor/street-architecture.mjs. A record
# stores wall-local millimetres, fitting, inset, shutter drop and pane shade.
OPENING = struct.Struct("<HIHHBBBB")
KINDS = ("window", "door", "garage", "grille", "shutter", "iron", "parapet", "shopfront")
INSETS = (None, "fanlight", "panel", "transom", "stepped", "steel", "divided", "fin")


def municipal_hints():
    context = read(Path(__file__).with_name("reference")/"regional_facade_context.json")
    verify(context, "regional-facade-context")
    return {bid: row for bid, row in context["hints"].items() if row.get("commercePermit")}


def display_bay(walls, hint):
    """A permit supports one inferred display, never a measured store or business name."""
    if not hint or not hint.get("commercePermit"):
        return None
    access = (hint.get("access") or {}).get("wallId")
    candidates = []
    for wall in walls:
        if access and access != wall["wallId"]:
            continue
        width, height = wall["sizeM"]
        for i, opening in enumerate(wall["openings"]):
            x, y, w, h = opening["rectM"]
            if (opening["kind"] != "window" or opening["status"] != "procedural"
                    or not .65 <= y < 1 or w < 1 or y+h+.62 > height or min(x, width-x-w) < .12):
                continue
            area = [x, .22, w, y+h+.58-.22]
            if not any(conflicts(area, other.get("nearRectM", other["rectM"]))
                       for other in wall["openings"] if other is not opening):
                candidates.append((w, wall["wallId"], i))
    return max(candidates)[1:] if candidates else None


def linear(rgb):
    return [round(255*(v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4)) for v in rgb]


def recipe(wall, slot, fit, display):
    design = wall["architecture"]
    width, height = wall["sizeM"]
    data, counts = bytearray(), Counter()
    for i, opening in enumerate(wall["openings"]):
        observed = opening["status"] == "candidate"
        kind = opening["kind"]
        x, y, w, h = opening["rectM"]
        inset = None
        if not observed and kind == "window":
            kind = opening.get("feature", kind)
            if kind == "balcony":
                kind = design["balustrade"]
                x, y, w, h = opening["nearRectM"]
            elif kind == "shopfront":
                # Recheck the permit, access and headroom before reusing a display.
                kind = "window"
            inset = opening.get("inset")
            if display == (wall["wallId"], i):
                h, y, kind, inset = y+h-.22, .22, "shopfront", None
        if wall["reverseAlong"]:
            x = width-x-w
        require(0 <= x < x+w <= width+.001 and 0 <= y < y+h <= height+.001,
                "Opening outside the street plane")
        drop = round(100*opening["closedFraction"]) if kind == "shutter" else 0
        shade = round(255*opening.get("paneSRGB", [.22])[0])
        require(opening["status"] in ("procedural", "candidate"), "Unknown opening provenance")
        code = KINDS.index(kind) | (128 if observed else 0)
        data.extend(OPENING.pack(*(round(v*1000) for v in (x,y,w,h)), code, INSETS.index(inset), drop, shade))
        counts[kind] += 1
        counts["candidate" if observed else "procedural"] += 1
    # Use the same small depth correction as the fitted far surfaces.
    base, right = np.array(wall["baseLocal"]), np.array(wall["right"])
    if fit:
        normal = np.cross(right, [0., 1., 0.])
        base = base+fit["offsetM"]*normal
        right = right+fit["slope"]*normal
    plane = [round(float(v), 7) for v in (*base, right[0], right[2], width, height)]
    return dict(slot=slot, plane=plane, accent=linear(design["accentSRGB"]), courses=design["corniceCourses"],
                bays=b64encode(data).decode("ascii")), counts


def attach(layer, rows, walls, hints, budget):
    """Spend remaining packet capacity only after the complete base mesh is frozen."""
    by_id = {w["wallId"]: w for w in walls}
    info = {r["wall"]: r for r in rows}
    used = len(encoded(layer))
    counts = Counter()
    for owner in layer["buildings"]:
        slots = {}
        for i, part in enumerate(owner["parts"]):
            if part.get("lod") == "far":
                slots.setdefault(part["wall"], i)
        candidates = [by_id[k] for k in slots if "architecture" in by_id[k] and by_id[k]["openings"]]
        display = display_bay(candidates, hints.get(owner["id"]))
        for wall in candidates:
            key = wall["wallId"]
            plan, features = recipe(wall, slots[key], info[key].get("shellFit"), display)
            size = len(encoded(plan)) + (0 if "architecture" in owner else len(b',"architecture":[]')-1)
            if used+size > budget:
                counts["deferred"] += 1
                continue
            owner.setdefault("architecture", []).append(plan)
            used += size
            counts.update(features)
            counts["walls"] += 1
            info[key]["architecture"] = dict(typology=wall["architecture"].get("typology", "neutral"),
                                             source="procedural", features=dict(features))
            if features["shopfront"]:
                info[key]["architecture"]["shopBasis"] = "parcel-permit"
    require(used == len(encoded(layer)) <= budget, "Street detail budget mismatch")
    return counts
