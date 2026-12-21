"""Second-pass architectural detailing from a checked facade lab and municipal hints."""
import argparse
from collections import Counter, defaultdict
from copy import deepcopy
import logging
from pathlib import Path
import tempfile

import numpy as np

from regional_pbr import conflicts, export_tile, UP
from regional_pbr_context import verify
from regional_world import digest, encoded, index_of, read, require
from world_grid import tile_bounds

# Pilot art direction by owner tile. No inferred neighborhood boundaries.
ZONES = {"x-29_y-12": "ciudad-vieja", "x-24_y-12": "centro",
         "x0_y-9": "buceo", "x1_y-9": "buceo"}
# Cornice courses, balcony and shutter probabilities, accent palette (sRGB).
PROFILES = {
    "ciudad-vieja": (3, .24, .42, [[.23,.32,.29], [.40,.22,.17], [.27,.34,.39]]),
    "centro": (2, .38, .25, [[.29,.32,.36], [.39,.26,.19], [.25,.35,.36]]),
    "buceo": (1, .65, .36, [[.67,.69,.68], [.31,.42,.47], [.61,.54,.45]]),
    "neutral": (1, .24, .25, [[.38,.38,.39], [.47,.42,.37]])}


def fraction(*keys):
    return int(digest(encoded(keys))[:8], 16)/2**32


def relocate(walls, access):
    """Fit one procedural entry near the projected access. Preserve camera candidates."""
    if not access:
        return False
    by_id = {w["wallId"]: w for w in walls}
    require(access["wallId"] in by_id, "Access belongs to another building")
    target = by_id[access["wallId"]]
    along = access["alongM"]
    require(0 <= along <= target["sizeM"][0]+.002 and 0 <= access["distanceM"] <= 3,
            "Invalid projected access")
    doors = [(w,o) for w in walls for o in w["openings"] if o["kind"] == "door"]
    if len(doors) != 1 or doors[0][1]["status"] != "procedural":
        return False
    origin, door = doors[0]
    bays = [o for o in target["openings"] if o["status"] == "procedural" and o["rectM"][1] < 1]
    if not bays:
        return False
    bay = min(bays, key=lambda o: abs(o["rectM"][0]+o["rectM"][2]/2-along))
    center = bay["rectM"][0]+bay["rectM"][2]/2
    if abs(center-along) > 1.5:
        return False

    def fits(wall, slot, rect):
        return (.13 <= rect[0] and rect[0]+rect[2] <= wall["sizeM"][0]-.13 and
                rect[1]+rect[3] <= wall["sizeM"][1]-.14 and
                all(o is slot or not conflicts(rect, o["rectM"]) for o in wall["openings"]))

    old = door["rectM"]
    replacement = [old[0], .91, old[2], 1.39]
    if bay is not door and not fits(origin, door, replacement):
        return False
    for position in (along, center):
        rect = [round(position-.52, 4), 0., 1.04, 2.27]
        if fits(target, bay, rect):
            if bay is not door:
                door.update(kind="window", rectM=replacement)
            bay.update(kind="door", rectM=rect, placement="municipal-access",
                       offsetM=round(abs(position-along), 4), distanceM=access["distanceM"])
            return True
    return False


def decorate(wall, zone, shop, *, treatment=None):
    """Assign deterministic features by building and bay. Keep the far proxy simple."""
    bid = wall["buildingId"]
    width, height = wall["sizeM"]
    courses, balconies, shutters, palette = PROFILES[zone]
    iron = .58 if zone == "ciudad-vieja" else .24
    if treatment:
        zone, courses, iron = treatment.trim, treatment.cornices, treatment.iron
        balconies, shutters = treatment.balcony, treatment.shutter
        palette = [[round(v/255, 4) for v in bytes.fromhex(code)] for code in treatment.palette]
    accent = palette[int(fraction(bid, "paint")*len(palette))]
    p, u = np.asarray(wall["baseLocal"]), np.asarray(wall["right"])
    wall["architecture"] = {"profile": zone, "source": "procedural", "accentSRGB": accent,
                            "balustrade": "iron" if fraction(bid, "rail") < iron else "parapet",
                            "corniceCourses": courses, "shopBasis": "parcel-permit" if shop else None,
                            "cutLocal": [v.tolist() for v in (p, p+width*u, p+width*u+height*UP, p+height*UP)]}
    rows = wall["openings"]
    for index, o in enumerate(rows):
        if o["status"] != "procedural" or o["kind"] != "window":
            continue
        x, y, w, h = o["rectM"]
        # Muted pane variation represents shadows and blinds behind opaque glass.
        o["paneSRGB"] = [round(v*(.68+.48*fraction(wall["wallId"], index, "shade")), 3)
                         for v in (.24, .31, .36)]
        feature = None
        if y < 1 and shop and height > 3.3:
            feature = "shopfront"
        elif y < 1:
            if not treatment or fraction(bid, "grilles") < treatment.grille:
                feature = "grille"
            elif fraction(bid, "blinds") < shutters:
                feature = "shutter"
        elif y < 18 and min(x, width-x-w) >= .24 and fraction(bid, "stack", round(x, 1)) < balconies:
            feature = "balcony"
        elif y < 24 and fraction(wall["wallId"], index, "shutter") < shutters:
            feature = "shutter"
        if feature == "shutter":
            o["closedFraction"] = round(.24+.49*fraction(bid, index, "drop"), 3)
        if feature in ("shopfront", "balcony"):
            # Lower the detailed opening to a display plinth or balcony threshold.
            delta = .68 if feature == "shopfront" else .88
            rect = [x, round(y-delta, 4), w, round(h+delta, 4)]
            if any(conflicts(rect, other.get("nearRectM", other["rectM"])) for other in rows if other is not o):
                continue
            o["nearRectM"] = rect
        if treatment and feature not in ("shopfront", "shutter") and y < 12 and w >= .7 and h >= 1:
            o["inset"] = treatment.inset
        if feature:
            o["feature"] = feature
    if shop and not any(o.get("feature") == "shopfront" for o in rows):
        wall["architecture"]["shopBasis"] = None


def prepare(lab, context):
    verify(lab, "regional-facade-lab")
    verify(context, "regional-facade-context")
    require("detailRevision" not in lab, "Expected an undecorated lab")
    tiles = deepcopy(lab["tiles"])
    owners = defaultdict(list)
    zones = {}
    require(len({t["id"] for t in tiles}) == len(tiles), "Repeated sector")
    for tile in tiles:
        bounds = tile_bounds(*index_of(tile["id"]))
        require(tile["bounds"] == bounds and tile["origin"] == [*bounds[:2], 0], "Incorrect tile frame")
        for w in tile["walls"]:
            require(w["wallId"] not in zones, "Repeated segment")
            owners[w["buildingId"]].append(w)
            zones[w["wallId"]] = ZONES.get(tile["id"], "neutral")
    require(context["worldRevision"] == lab["worldRevision"]
            and context["observationRevision"] == lab["observationRevision"]
            and context["wallSet"] == digest(encoded(sorted(zones)))
            and context["hints"].keys() <= owners.keys(), "Stale municipal context")
    counts = Counter()
    for bid, walls in sorted(owners.items()):
        hints = context["hints"].get(bid, {})
        if relocate(walls, hints.get("access")):
            counts["municipalEntries"] += 1
        # Assign at most one commercial module. Prefer a wall with an entrance.
        candidates = [w for w in walls if w["sizeM"][1] > 3.3 and any(
            o["kind"] == "window" and o["status"] == "procedural" and o["rectM"][1] < 1
            for o in w["openings"])]
        shop = max(candidates, key=lambda w: (any(o["kind"] == "door" for o in w["openings"]),
                                              w["sizeM"][0], w["wallId"]), default=None)
        for w in walls:
            decorate(w, zones[w["wallId"]], w is shop and hints.get("commercePermit", False))
            counts.update(o["feature"] for o in w["openings"] if "feature" in o)
            counts["commercialModules"] += any(o.get("feature") == "shopfront" for o in w["openings"])
            counts["cornices"] += 1
    return tiles, dict(counts)


def build(lab, context, out):
    require(not out.exists(), "Choose a new output folder")
    tiles, counts = prepare(lab, context)
    result = {**lab, "tiles": [], "baseRevision": lab["revision"], "detailRevision": 1,
              "contextRevision": context["revision"], "detailCounts": counts}
    del result["revision"]
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        folder = Path(tmp)/"modules"
        folder.mkdir()
        for tile in tiles:
            updated = export_tile(folder, tile, tile["walls"])
            result["tiles"].append(updated)
        result["revision"] = digest(encoded(result))
        (folder/"facades.json").write_bytes(encoded(result))
        folder.rename(out)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("lab", "context", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    report = build(read(args.lab), read(args.context), args.out)
    logging.info("Details %s", report["detailCounts"])
