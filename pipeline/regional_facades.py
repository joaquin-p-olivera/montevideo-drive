"""Derive versioned facade layers without modifying a certified world or its GLBs."""
import argparse
from collections import Counter, defaultdict
from contextlib import nullcontext
import json
import math
from pathlib import Path
import tempfile

import numpy as np
import rasterio
from rasterio.mask import mask
from shapely.geometry import shape

import config
import facades
import regional_archive
import regional_seams
from regional_world import digest, encoded, index_of, read, require

REFERENCE = Path(__file__).parent / "reference/facade_colors.json"
PALETTE = ((.92, .91, .88), (.88, .85, .78), (.86, .80, .68), (.78, .78, .76),
           (.83, .76, .64), (.90, .84, .64), (.74, .78, .80), (.80, .82, .72))


def observations(data, origin):
    """Footprint ordinals are local to the observation set, never regional building IDs."""
    rows = data["buildings"]
    require(len({b["footprint"] for b in rows}) == len(rows), "Duplicate photo footprint")
    for b in rows:
        require(len(b["rgb"]) == 3 and all(0 <= c <= 1 for c in b["rgb"])
                and all(math.isfinite(b[k]) for k in ("x", "y", "spread")) and b["spread"] >= 0
                and 0 <= b.get("brick", 0) <= 1 and b.get("brick_views", 0) >= 0 and b["photos"] >= 0,
                "Invalid photo observation")
    trusted = facades.trusted_colors(rows)
    result = defaultdict(list)
    for row in rows:
        if row["footprint"] in trusted and row["padron"] is not None:
            xy = (row["x"] + origin[0], row["y"] + origin[1])
            result[str(row["padron"])].append((xy, trusted[row["footprint"]]))
    return result


def match_photos(buildings, photos):
    """Reject ambiguous same-parcel joins in either direction, including across tiles."""
    parcels = defaultdict(list)
    for bid, (record, poly) in buildings.items():
        if record["parcel"] in photos:
            parcels[record["parcel"]].append((bid, poly.centroid))
    matches = defaultdict(list)
    for parcel, candidates in parcels.items():
        for xy, sample in photos[parcel]:
            near = [(bid, math.dist(xy, (p.x, p.y))) for bid, p in candidates]
            near = [(bid, d) for bid, d in near if d <= 3]
            if len(near) == 1:
                bid, distance = near[0]
                matches[bid].append((sample, round(distance, 2)))
    return {bid: values[0] for bid, values in matches.items() if len(values) == 1}


def parapet(dataset, poly):
    if dataset is None:
        return None
    band = poly.buffer(-.15).difference(poly.buffer(-.9))
    if band.is_empty:
        return None
    try:
        image, _ = mask(dataset, [band], indexes=[1, 2, 3], crop=True, filled=False)
    except ValueError:  # footprint outside the orthophoto
        return None
    pixels = image.data[:, ~np.ma.getmaskarray(image).any(axis=0)].T / 255.
    lum = pixels.mean(axis=1)
    valid = pixels[(lum > .25) & (lum < .97)]
    return facades.classify_color(valid) if len(valid) >= 8 else None


def describe(record, match=None, roof=None):
    height = record["heightM"]
    require(math.isfinite(height) and .2 < height < 300, "Invalid building height")
    # Without PH attributes the intermediate class is a height proxy only.
    style = ("tower" if height >= facades.TOWER_MIN_H else
             "block" if height >= facades.BLOCK_MIN_H else "house")
    floors, floor_h, ground_h = facades.floor_layout(height, style)
    key = int(digest(record["id"].encode())[:8], 16)
    material, color = roof or ("plaster", list(PALETTE[key % len(PALETTE)]))
    source = "orthophoto-parapet" if roof else "procedural"
    evidence = {}
    if match:
        sample, distance = match
        # No roof override here: preserve the provenance of the selected tint.
        material, color = facades.from_photo(sample, None, None)
        source = "street-photo"
        evidence = {"photos": sample[2], "centroidDistanceM": distance}
    return {"id": record["id"], "style": style, "floors": floors, "floorHeightM": floor_h,
            "groundHeightM": ground_h, "heightM": height, "layoutSource": "height-estimate",
            "material": material, "colorSRGB": color, "appearanceSource": source,
            "evidence": evidence, "geometryReview": record.get("quality", {}).get("reviewRequired", True)}


def owned(world, root):
    records = {}
    for tile in world["tiles"]:
        sid = tile["id"]
        require(list(index_of(sid)) == tile["index"], "Invalid tile frame")
        urban = read(root / tile["metadata"]["urban"]["path"])
        models = [b for b in urban["ownedBuildings"] if b["status"] == "mesh"]
        require(urban["id"] == sid and sorted(b["id"] for b in models) == sorted(tile["buildingIds"]),
                "Urban model mismatch")
        for b in models:
            require(b["owner"] == sid and b["id"] not in records, "Invalid facade ownership")
            records[b["id"]] = b
    buildings = {}
    for region in world["regions"]:
        features = read(root / region["footprints"]["path"])["features"]
        for feature in features:
            bid = feature["id"]
            if bid not in records or records[bid]["owner"] not in region["tileIds"]:
                continue
            require(bid not in buildings and feature["properties"]["owner"] == records[bid]["owner"],
                    "Inconsistent owner footprint")
            poly = shape(feature["geometry"])
            require(poly.is_valid and poly.area > 0, "Invalid owner polygon")
            buildings[bid] = (records[bid], poly)
    require(records.keys() == buildings.keys(), "Missing model footprint")
    return buildings


def build(root, revision, out, photo_file=REFERENCE, ortho=None, preview=False):
    regional_archive.verify_world(root, revision)
    world = read(root / "world.json")
    buildings = owned(world, root)
    if photo_file == REFERENCE:
        x, y, east, north = config.BBOX
        origin = [(x+east)/2, (y+north)/2]
    else:
        require(read(photo_file)["crs"] == config.CRS, "Expected projected photo centroids")
        origin = [0, 0]
    matches = match_photos(buildings, observations(read(photo_file), origin))
    catalog = {"kind": "regional-facades", "schemaVersion": 1, "worldRevision": revision,
               "photosSha256": regional_archive.hash_file(photo_file), "photoOrigin": origin,
               "orthoSha256": regional_archive.hash_file(ortho) if ortho else None, "tiles": []}
    counts = Counter()
    require(not out.exists(), "Use a new facade output directory")
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp, (
        rasterio.open(ortho) if ortho else nullcontext()
    ) as raster:
        if raster is not None:
            require(raster.crs == rasterio.crs.CRS.from_string(config.CRS) and raster.count >= 3
                    and all(t == "uint8" for t in raster.dtypes[:3]), "Expected EPSG:5382 RGB8 raster")
        folder = Path(tmp) / "facades"
        folder.mkdir()
        for tile in sorted(world["tiles"], key=lambda t: t["id"]):
            sid = tile["id"]
            rows = []
            for bid in sorted(tile["buildingIds"]):
                record, poly = buildings[bid]
                roof = None if bid in matches else parapet(raster, poly)
                row = describe(record, matches.get(bid), roof)
                if roof and raster.tags().get("source") == "municipal-lidar-building-rgb":
                    row["appearanceSource"] = "lidar-rgb-parapet"
                counts[row["appearanceSource"]] += 1
                rows.append(row)
            data = encoded({"tile": sid, "buildings": rows})
            entry = {"id": sid, "path": sid+".json", "sha256": digest(data), "count": len(rows)}
            (folder / entry["path"]).write_bytes(data)
            if preview and rows:
                from regional_facade_preview import texture
                source = (root / tile["assets"]["buildings"]["path"]).read_bytes()
                meshes = regional_seams.primitives(source)
                require(set(meshes) == set(tile["buildingIds"]), "Preview node mismatch")
                blob = texture(source, meshes, {r["id"]: r for r in rows})
                entry["preview"] = {"path": sid+".glb", "sha256": digest(blob)}
                (folder / entry["preview"]["path"]).write_bytes(blob)
            catalog["tiles"].append(entry)
        catalog["sources"] = dict(counts)
        catalog["revision"] = digest(encoded(catalog))
        (folder / "facades.json").write_bytes(encoded(catalog))
        folder.rename(out)
    return catalog


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--world", type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--photos", type=Path, default=REFERENCE)
    parser.add_argument("--ortho", type=Path)
    parser.add_argument("--preview", action="store_true")
    parser.add_argument("--out", type=Path, required=True)
    a = parser.parse_args()
    report = build(a.world, a.revision, a.out, a.photos, a.ortho, a.preview)
    print(json.dumps({"revision": report["revision"], "sources": report["sources"]}))


if __name__ == "__main__":
    main()
