"""Package validated regional terrain, urban geometry and props as an immutable web catalog.

This is an experimental exporter, not the production Buceo exporter. Its inputs
are complete batches from regional_area, regional_urban and regional_props.
"""
import argparse
import hashlib
import json
import re
import shutil
import struct
import tempfile
from pathlib import Path

from world_grid import GRID, tile_bounds, tile_id

LAYERS = {"terrain": ("area", "terrain.glb"), "streets": ("urban", "streets.glb"),
          "buildings": ("urban", "buildings.glb"), "props": ("props", "props.glb")}
VERTICAL = "native-municipal-lidar-z; datum unverified"
TILE_RE = re.compile(r"x(-?\d+)_y(-?\d+)$")


def read(path):
    return json.loads(path.read_text())


def encoded(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n").encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def index_of(identifier):
    match = TILE_RE.fullmatch(identifier)
    require(match, f"Invalid tile ID: {identifier}")
    ix, iy = map(int, match.groups())
    require(tile_id(ix, iy) == identifier, f"Noncanonical tile ID: {identifier}")
    return ix, iy


def glb_json(data):
    require(len(data) >= 20, "Truncated GLB")
    magic, version, length, n, kind = struct.unpack_from("<4sIIII", data)
    require((magic, version, length, kind) == (b"glTF", 2, len(data), 0x4E4F534A)
            and n <= len(data) - 20 and n % 4 == 0, "Invalid GLB header")
    result = json.loads(data[20:20 + n])
    require(result.get("asset", {}).get("version") == "2.0", "Invalid GLTF version")
    # Standalone binary payloads only: no external buffers/images or network dependencies.
    require(all("uri" not in buffer for buffer in result.get("buffers", []))
            and all("uri" not in img for img in result.get("images", [])),
            "GLB contains external resources")
    return result


def unique_ids(rows, label):
    ids = [row["id"] for row in rows]
    require(len(ids) == len(set(ids)), f"Duplicate {label} IDs")
    return set(ids)


def package(area, urban, props, out):
    roots = {"area": Path(area), "urban": Path(urban), "props": Path(props)}
    out = Path(out)
    require(not out.exists(), f"Output already exists: {out}")
    reports = {key: read(root / "report.json") for key, root in roots.items()}
    for key, kind in (("area", "regional-area-report"), ("urban", "regional-urban-validation"),
                      ("props", "regional-props-validation")):
        require(reports[key].get("schemaVersion") == 1 and reports[key].get("kind") == kind,
                f"Invalid {key} report")
    require(reports["urban"].get("passed") is True and reports["props"].get("passed") is True
            and reports["props"].get("validation", {}).get("passed") is True,
            "Urban/props validation did not pass")
    require(all(s.get("passed") is True for s in reports["area"]["seams"]),
            "Terrain seam validation did not pass")
    ids = unique_ids(reports["area"]["sectors"], "terrain sector")
    require(ids and all(unique_ids(report["sectors"], "sector") == ids
                        for report in reports.values()), "Mismatched report sector sets")
    for key, root in roots.items():
        require({p.parent.name for p in root.glob(f"*/{key}.json")} == ids,
                f"Mismatched {key} sector files")

    raw = {}
    all_buildings, all_props = {}, set()
    for identifier in sorted(ids):
        ix, iy = index_of(identifier)
        bounds = tile_bounds(ix, iy)
        origin = [bounds[0], bounds[1], 0]
        info = {key: read(root / identifier / f"{key}.json") for key, root in roots.items()}
        for key, manifest in info.items():
            require(manifest.get("kind") == f"regional-{key}" and manifest.get("schemaVersion") == 1
                    and manifest.get("id") == identifier and manifest.get("grid") == GRID
                    and manifest.get("bounds") == bounds and manifest.get("origin") == origin
                    and manifest.get("verticalReference") == VERTICAL, f"Mismatched {key} frame for {identifier}")
        require(info["area"].get("status") == "terrain-prepared", f"No terrain for {identifier}")
        owned = info["urban"]["ownedBuildings"]
        unique_ids(owned, "building")
        for b in owned:
            require(b["owner"] == identifier and b["id"] not in all_buildings, "Duplicate/misowned building")
            all_buildings[b["id"]] = b
        prop_ids = unique_ids(info["props"]["instances"], "prop")
        require(not (prop_ids & all_props) and all(p["owner"] == identifier for p in info["props"]["instances"]),
                "Duplicate/misowned prop")
        all_props |= prop_ids
        raw[identifier] = info

    out.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix=".world-", dir=out.parent))
    try:
        (staging / "assets").mkdir()
        (staging / "metadata").mkdir()

        def save(data, suffix, folder):
            sha = digest(data)
            path = f"{folder}/{sha}.{suffix}"
            target = staging / path
            if not target.exists():
                target.write_bytes(data)
            return {"path": path, "bytes": len(data), "sha256": sha}

        tiles = []
        for identifier, info in raw.items():
            owned = info["urban"]["ownedBuildings"]
            meshes = {b["id"] for b in owned if b["status"] == "mesh"}
            props_ids = {p["id"] for p in info["props"]["instances"]}
            dependencies, missing = {}, []
            seen = set()
            for ref in info["urban"]["buildingReferences"]:
                bid, owner = ref["id"], ref["owner"]
                index_of(owner)
                require(owner != identifier and bid not in seen, "Duplicate/self building reference")
                seen.add(bid)
                if owner in ids:
                    b = all_buildings.get(bid)
                    require(b is not None and b["owner"] == owner and identifier in b["references"],
                            f"Broken internal building reference: {bid}")
                    if b["status"] == "mesh":
                        require(ref["status"] == "mesh", f"Reference status mismatch: {bid}")
                        dependencies.setdefault(owner, []).append(bid)
                        continue
                missing.append({"id": bid, "owner": owner, "status": ref["status"]})
            # Ensure owners and referring manifests agree, in both directions.
            for b in owned:
                for target in b["references"]:
                    if target in raw and target != identifier:
                        require(any(r["id"] == b["id"] and r["owner"] == identifier
                                    for r in raw[target]["urban"]["buildingReferences"]),
                                f"Missing reverse building reference: {b['id']}")
            assets = {}
            for layer, (source, filename) in LAYERS.items():
                data = (roots[source] / identifier / filename).read_bytes()
                model = glb_json(data)
                if layer in ("buildings", "props"):
                    names = [n.get("name") for n in model.get("nodes", [])]
                    expected = meshes if layer == "buildings" else props_ids
                    require(len(names) == len(expected) and set(names) == expected,
                            f"GLB {layer} nodes don't match {identifier} manifest")
                assets[layer] = save(data, "glb", "assets")
            tiles.append({"id": identifier, "index": list(index_of(identifier)),
                          "bounds": info["area"]["bounds"], "origin": info["area"]["origin"],
                          "assets": assets, "metadata": {k: save(encoded(v), "json", "metadata")
                                                        for k, v in info.items()},
                          "buildingIds": sorted(meshes),
                          "buildingDependencies": [{"tile": k, "ids": sorted(v)} for k, v in sorted(dependencies.items())],
                          "missingBuildingReferences": missing,
                          "coverage": {"terrainKnown": info["area"]["terrain"]["knownVertices"],
                                       "terrainTotal": info["area"]["terrain"]["totalVertices"],
                                       "buildings": len(meshes), "props": len(props_ids),
                                       "surfaces": info["urban"]["surfaces"]}})
        catalog = {"kind": "regional-world", "schemaVersion": 1, "grid": GRID,
                   "verticalReference": VERTICAL, "axes": "GLB east, up, -north",
                   "tiles": tiles,
                   "reports": {k: save(encoded(v), "json", "metadata") for k, v in reports.items()}}
        # Keep the complete owner and external-footprint evidence so a later
        # composition can verify the actual geometry across independent batches.
        footprints = roots["urban"] / "footprints.geojson"
        if footprints.exists():
            catalog["footprints"] = save(encoded(read(footprints)), "json", "metadata")
        review = roots["props"] / "review.json"
        if review.exists():
            catalog["review"] = save(review.read_bytes(), "json", "metadata")
        catalog["revision"] = digest(encoded(catalog))
        (staging / "world.json").write_bytes(encoded(catalog))
        require(not out.exists(), f"Output already exists: {out}")
        staging.rename(out)
        return catalog
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("area", "urban", "props", "out"):
        parser.add_argument(f"--{key}", type=Path, required=True)
    args = parser.parse_args()
    result = package(args.area, args.urban, args.props, args.out)
    print(json.dumps({"revision": result["revision"], "tiles": len(result["tiles"]),
                      "assetBytes": sum(a["bytes"] for t in result["tiles"] for a in t["assets"].values()),
                      "buildings": sum(t["coverage"]["buildings"] for t in result["tiles"]),
                      "props": sum(t["coverage"]["props"] for t in result["tiles"]),
                      "unresolvedReferenceOccurrences": sum(len(t["missingBuildingReferences"]) for t in result["tiles"])}, indent=2))


if __name__ == "__main__":
    main()
