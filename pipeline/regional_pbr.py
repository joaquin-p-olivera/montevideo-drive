"""Generate detached facade modules for inspection. Never rewrite a world or its shells."""
import argparse
from collections import Counter
import math
import operator
from pathlib import Path
import tempfile

import numpy as np

import facade_photos
import regional_archive
import regional_facades
import regional_seams
from regional_pbr_trim import fittings
import regional_pbr_utilities as utilities
from regional_pbr_glb import PERIOD, Sector
from regional_world import GRID, VERTICAL, digest, encoded, read, require

# PE review F2-07 J6: intervening mesh at the 2025 camera pose.
EXCLUDED = {"2e844a8ad237c8690e5e64be": "occlusion-review",
            # M-014: hold the four other review samples until PE can inspect the source views.
            "6ddb82275098d4b0308b4dbc": "photo-review",
            "ee7d7588482ce42b4a3b5327": "photo-review",
            "08f31ddd836c1c6e19147586": "photo-review",
            "d84a975cbdd1f3458a98b1b4": "photo-review"}
UP = np.array([0., 1., 0.])
TRIM = ("metal", [.65, .66, .63])
SILL = ("concrete", [.82, .79, .73])
PANEL = {"window": ("glass", [.22, .33, .41]), "door": ("wood", [.42, .26, .16]),
         "garage": ("metal", [.44, .48, .49])}


def select(data, revision, buildings, tiles):
    require(data["kind"] == "regional-wall-observations" and data["worldRevision"] == revision
            and data["crs"] == GRID["crs"] and data["schemaVersion"] == 1
            and data["revision"] == digest(encoded({k:v for k,v in data.items() if k != "revision"})),
            "Mismatched wall observations")
    selected = {tile["tile"]: [] for tile in data["tiles"]}
    require(selected.keys() <= tiles.keys() and len(selected) == len(data["tiles"]), "Unknown or duplicate tile")
    seen, skipped = set(), {}
    for w in sorted(data["walls"], key=lambda row: row["wallId"]):
        bid, wid = w["buildingId"], w["wallId"]
        require(bid in buildings and wid not in seen and digest(encoded([bid, w["endpoints"]]))[:24] == wid,
                "Invalid or duplicate wall ID")
        seen.add(wid)
        record, poly = buildings[bid]
        require(record["owner"] in selected, "Wrong sector")
        if wid in EXCLUDED or w["frontage"] != "likely-street":
            skipped[wid] = EXCLUDED.get(wid, "unconfirmed-frontage")
            continue
        matches = [(a,b,n) for _,a,b,n in facade_photos.walls([poly])
                   if sorted(np.round([a,b], 3).tolist()) == w["endpoints"]]
        require(len(matches) == 1, "Wall does not match owner footprint")
        require(w["estimatedMaterial"] in ("plaster", "brick", "concrete") and len(w["tintSRGB"]) == 3
                and all(0 <= c <= 1 for c in w["tintSRGB"]), "Invalid appearance")
        selected[record["owner"]].append((w, matches[0]))
    return selected, skipped


def conflicts(a, b):
    x, y, w, h = a
    X, Y, W, H = b
    return x < X+W+.16 and X < x+w+.16 and y < Y+H+.16 and Y < y+h+.16


def layout(wall, width, info, entrance):
    """Keep candidate positions. Fill gaps with explicitly synthetic bays."""
    height = info["heightM"]
    result = []
    def add(item):
        x, y, w, h = item["rectM"]
        if (.13 <= x and y >= 0 and w >= .4 and h >= .5 and x+w <= width-.13 and y+h <= height-.14
                and not any(conflicts(item["rectM"], other["rectM"]) for other in result)):
            result.append(item)

    for item in wall.get("openings", []):
        require(item["kind"] in PANEL and item["status"] == "candidate" and len(set(item["imageIds"])) >= 2
                and len(item["rectM"]) == 4 and all(map(math.isfinite, item["rectM"])), "Invalid opening")
        add(item)
    bays = max(1, round(width/2.55))
    pitch = width/bays
    for level in range(info["floors"]):
        base = 0 if not level else info["groundHeightM"] + (level-1)*info["floorHeightM"]
        for i in range(bays):
            door = entrance and level == 0 and i == 0
            w = 1.04 if door else min(1.65, pitch*.59)
            rect = [round((i+.5)*pitch-w/2, 4), round(base+(0 if door else .91), 4), w, 2.27 if door else 1.39]
            add({"kind": "door" if door else "window", "status": "procedural", "rectM": rect})
    return result


def facade(sector, item, detailed, *, transform=operator.matmul):
    """Local +U points right when looking at the wall from the street."""
    wid = item["wallId"]
    p, u = map(np.asarray, (item["baseLocal"], item["right"]))
    n = np.cross(u, UP)
    width, height = item["sizeM"]
    surface = (item["material"], item["tintSRGB"])
    finish = item.get("finish") if detailed else None
    if finish:
        sector.aged = True

    def front(material, x, y, w, h, d=0., sides=0.):
        if min(w, h) < .0001:
            return
        a, r, t, z = p+x*u+y*UP+d*n, w*u, h*UP, sides*n
        sector.quad(wid, *material, a, r, t, (x, -y))
        if sides:
            # Positive sides extrude trim. Negative sides line a recessed panel.
            for b, v, s in ((a, z, t), (a+r, t, z), (a+t, z, r), (a, r, z)):
                sector.quad(wid, *material, b-z, v, s, (0., 0.))

    def quad(material, corner, right, up):
        basis = np.stack([u, UP, n])
        sector.quad(wid, *material, p+transform(corner, basis), transform(right, basis), transform(up, basis), (0., 0.))

    design = item.get("architecture") if detailed else None
    trim = ("metal", design["accentSRGB"]) if design else TRIM
    holes = []
    for opening in item["openings"]:
        x, y, w, h = opening.get("nearRectM", opening["rectM"]) if design else opening["rectM"]
        if item["reverseAlong"]:
            x = width-x-w
        holes.append((x, y, w, h))
        kind = opening["kind"]
        panel = ("glass", opening["paneSRGB"]) if design and "paneSRGB" in opening else PANEL[kind]
        front(panel, x, y, w, h, -.13 if detailed else 0., -.13 if detailed else 0.)
        if not detailed:
            continue
        # Thin face strips share the existing recessed reveal. Keep solid frame
        # returns on the classic export, where there are no external fittings.
        depth = 0. if design else .065
        for xx in (x, x+w-.06):
            front(trim, xx, y, .06, h, -.065, depth)
        for yy in (y, y+h-.06):
            front(trim, x+.06, yy, w-.12, .06, -.065, depth)
        if kind == "window":
            front(trim, x+w/2-.022, y+.06, .044, h-.12, -.076, .054 if not design or y < 10 else 0.)
            if not design or opening.get("feature") != "balcony":
                front(SILL, x-.075, y-.075, w+.15, .075, .105, .105)
            if design:
                fittings(front, quad, opening, design, x, y, w, h, item["material"])
        elif kind == "door":
            front(trim, x+w-.18, y+.86, .045, .26, -.035, .095)
            if design and opening["status"] == "procedural":
                panel = ("wood", [.34, .20, .12])
                for offset in (.16, .57, .98):
                    front(panel, x+.13, y+offset, w-.38, .32, -.103, .027)
                front(("glass", [.20,.27,.31]), x+.1, y+1.52, w-.2, .60, -.11, .02)
                front(trim, x+w*.5-.016, y+1.52, .032, .60, -.085, .025)
        else:
            for offset in np.arange(.25, h-.08, .25):
                front(trim, x+.06, y+offset, w-.12, .025, -.10, .03)

    def masonry(x, y, w, h):
        if not finish or w < .0001:
            front(surface, x, y, w, h)
            return
        wear = finish["weathering"]
        # Extra samples only on the splash zone and at the roof. Keep bay edges
        # continuous by evaluating the same function in wall-local metres.
        count = max(1, int(np.ceil(w/.42))) if y < .8 or y+h > height-.7 else 1
        for i in range(count):
            a, b = x+w*i/count, x+w*(i+1)/count
            corners = np.array([[a,y],[b,y],[b,y+h],[a,y+h]])
            colors = utilities.patina(corners, height, surface[1], wear, finish["fixtures"])
            front((surface[0], colors), a, y, b-a, h)

    # Partition the visible wall into horizontal bands with true openings.
    levels = sorted({0., height} | {v for _,y,_,h in holes for v in (y, y+h)})
    if finish:
        levels = sorted(set(levels) | {v for v in (.21,.65,height-.72) if 0 < v < height
                                      and min(abs(z-v) for z in levels) > .015})
    for low, high in zip(levels, levels[1:]):
        cursor = 0.
        for x, y, w, h in sorted(holes):
            if y < high and y+h > low:
                masonry(cursor, low, x-cursor, high-low)
                cursor = x+w
        masonry(cursor, low, width-cursor, high-low)
    if detailed:
        if design and design["profile"] != "buceo":
            # A projecting string course above the shops and clear of openings.
            band = 3.23
            if height > 4 and all(y > band+.16 or y+h < band-.1 for _,y,_,h in holes):
                front(SILL, 0., band, width, .12, .10, .10)
                if design["profile"] == "ciudad-vieja":
                    front(SILL, 0., band-.066, width, .066, .055, .055)
        courses = design["corniceCourses"] if design else 1
        free = height - max((y+h for _,y,_,h in holes), default=0.)
        for i in range(courses):
            if .12+i*.07 <= free:
                front(SILL, 0., height-.12-i*.07, width, .12 if i == 0 else .07,
                      .09+.055*(courses-i-1), .09+.055*(courses-i-1))
    if finish:
        utilities.draw(front, quad, item)


def module(wall, segment, origin, ground, info, entrance):
    a, b, normal = segment
    if np.dot([b[1]-a[1], a[0]-b[0]], normal) < 0:
        a, b = b, a
    width = float(np.linalg.norm(b-a))
    east, north = (b-a)/width
    return {"wallId": wall["wallId"], "buildingId": wall["buildingId"], "endpoints": wall["endpoints"],
            "baseLocal": [a[0]-origin[0], ground-origin[2], origin[1]-a[1]], "right": [east, 0., -north],
            "sizeM": [width, info["heightM"]], "reverseAlong": np.round(a, 3).tolist() != wall["endpoints"][0],
            "material": wall["estimatedMaterial"], "tintSRGB": wall["tintSRGB"], "confidence": wall["confidence"],
            "openings": layout(wall, width, info, entrance), "ranges": {}}


def export_tile(folder, tile, items):
    result = {k: tile[k] for k in ("id", "origin", "bounds")}
    result.update(walls=items, lods={})
    if items:
        for name in ("near", "far"):
            sector = Sector()
            for item in items:
                facade(sector, item, name == "near")
            glb, stats, ranges = sector.pack(compact=all("architecture" in item for item in items))
            for item in items:
                item["ranges"][name] = ranges[item["wallId"]]
            path = tile["id"]+"-"+name+".glb"
            (folder/path).write_bytes(glb)
            result["lods"][name] = {**stats, "path": path, "sha256": digest(glb)}
    return result


def build(root, revision, evidence, out):
    require(not out.exists(), "Choose an unused output directory")
    regional_archive.verify_world(root, revision)
    world, data = read(root/"world.json"), read(evidence)
    tiles = {t["id"]: t for t in world["tiles"]}
    buildings = regional_facades.owned(world, root)
    selected, skipped = select(data, revision, buildings, tiles)
    manifest = {"kind": "regional-facade-lab", "schemaVersion": 1, "worldRevision": revision,
                "observationRevision": data["revision"], "crs": GRID["crs"], "verticalReference": VERTICAL,
                "axes": ["east", "up", "south"], "uvRepeatM": PERIOD, "excluded": skipped, "tiles": []}
    out.parent.mkdir(parents=True, exist_ok=True)
    counts = Counter()
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        folder = Path(tmp)/"modules"
        folder.mkdir()
        for sid, walls in sorted(selected.items()):
            tile, items = tiles[sid], []
            if walls:
                meshes = regional_seams.primitives((root/tile["assets"]["buildings"]["path"]).read_bytes())
                entrances = {w["buildingId"] for w,_ in walls for o in w.get("openings", []) if o["kind"] == "door"}
                for wall, segment in walls:
                    bid = wall["buildingId"]
                    info = regional_facades.describe(buildings[bid][0])
                    ground = float(meshes[bid][0][:, 1].min())
                    item = module(wall, segment, tile["origin"], ground, info, bid not in entrances)
                    if any(o["kind"] == "door" for o in item["openings"]):
                        entrances.add(bid)
                    items.append(item)
                    counts.update(o["status"]+"-"+o["kind"] for o in item["openings"])
            manifest["tiles"].append(export_tile(folder, tile, items))
        require(any(t["walls"] for t in manifest["tiles"]), "No eligible walls")
        manifest["openingCounts"] = dict(counts)
        manifest["revision"] = digest(encoded(manifest))
        (folder/"facades.json").write_bytes(encoded(manifest))
        folder.rename(out)
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("world", "observations", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    parser.add_argument("--revision", required=True)
    args = parser.parse_args()
    result = build(args.world, args.revision, args.observations, args.out)
    print(result["revision"], result["openingCounts"])
    for tile in result["tiles"]:
        print(tile["id"], len(tile["walls"]), tile["lods"])
