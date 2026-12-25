"""Export reviewed wall geometry for a pinned, visual-only playable corridor."""
import argparse
import base64
from collections import defaultdict
import gzip
import json
from pathlib import Path
import struct

import numpy as np

from regional_pbr_glb import ROUGHNESS
from regional_reconstruction_delivery import rebuild
from regional_reconstruction_package import verified
from regional_reconstruction_shell import clip
from regional_seams import primitives
from regional_world import digest, encoded, glb_json, read, require


def binary(data):
    return base64.b64encode(data).decode("ascii")


def extract(blob, ranges, keys):
    """Preserve the reviewed GLB quad positions and linear RGBA bytes exactly."""
    doc = glb_json(blob)
    start = 28+struct.unpack_from("<I", blob, 12)[0]
    parts = []
    for key in keys:
        for span in ranges[key]:
            primitive = doc["meshes"][0]["primitives"][span["primitive"]]
            material = doc["materials"][primitive["material"]]["name"]
            first, count = span["firstTriangle"], span["count"]
            require(first % 2 == count % 2 == 0 and count > 0, "Invalid wall quads")

            def attribute(name, component, width):
                spec = doc["accessors"][primitive["attributes"][name]]
                view = doc["bufferViews"][spec["bufferView"]]
                require(spec["componentType"] == component and view["byteLength"] == spec["count"]*width
                        and 2*(first+count) <= spec["count"], "Unsupported facade layout")
                pos = start+view["byteOffset"]+2*first*width
                return binary(blob[pos:pos+2*count*width])

            parts.append(dict(wall=key, material=material, roughness=ROUGHNESS[material],
                              position=attribute("POSITION", 5126, 12), color=attribute("COLOR_0", 5121, 4)))
    return parts


def export_tile(folder, sources, row, manifest, tile, corridor):
    key = row["sector"]
    patch = verified(folder/key/"package.json", row["package"])
    edits = [edit["id"] for edit in patch["walls"]]
    accepted = edits+patch["additions"]
    require(patch["kind"] == "regional-near-patch" and patch["inspectionOnly"]
            and patch["integration"] == manifest["revision"] and patch["sector"] == key == tile["id"]
            and patch["origin"] == tile["origin"] and len(set(accepted)) == len(accepted)
            and sorted(accepted) == sorted(row["accepted"]) and row["views"]
            and all(0 <= v["mae"] <= .15 and 0 <= v["changedFraction"] <= .005 for v in row["views"]),
            "Unverified playback package")
    if not edits:
        return None
    source = sources/(key+".json")
    require(digest(source.read_bytes()) == manifest["files"]["facades/"+source.name], "Wrong wall source")
    metadata = read(source)
    require(metadata["id"] == key and metadata["origin"] == tile["origin"], "Wrong wall origin")
    asset = tile["assets"]["buildings"]
    require(asset["path"] == "assets/"+asset["sha256"]+".glb"
            and manifest["files"][asset["path"]] == asset["sha256"], "Unrelated building catalog")
    data = gzip.decompress((corridor/(asset["path"]+".gz")).read_bytes())
    require(digest(data) == asset["sha256"] and len(data) == asset["bytes"], "Damaged corridor shell")
    meshes = primitives(data)
    walls = metadata["walls"]
    blob = rebuild(walls, patch)
    groups = defaultdict(list)
    selected = set(edits)
    for wall in walls:
        if wall["wallId"] in selected:
            groups[wall["buildingId"]].append(wall)
    buildings = []
    for owner, plans in sorted(groups.items()):
        require(owner in tile["buildingIds"] and owner in meshes, "Different building owner")
        vertices, indices = meshes[owner]
        triangles = vertices[indices]
        for wall in plans:
            clipped = clip(triangles, wall)
            require(len(clipped) and not np.array_equal(triangles, clipped), "Unmatched shell cut")
            triangles = clipped
        parts = extract(blob, patch["ranges"], [w["wallId"] for w in plans])
        buildings.append(dict(id=owner, shell=binary(triangles.astype("<f4").tobytes()), parts=parts))
    return dict(id=key, origin=tile["origin"], buildingsSha256=asset["sha256"], package=row["package"],
                attribution=patch["attribution"], buildings=buildings)


def build(integration, revision, corridor, sources):
    manifest = verified(integration, revision)
    world = read(corridor/"world.json")
    require(manifest["kind"] == "regional-integration" and world["kind"] == "regional-world"
            and world["compression"] == "gzip" and world["grid"]["crs"] == "EPSG:5382",
            "Expected regional corridor")
    tiles = {t["id"]: t for t in world["tiles"]}
    result, seen = [], set()
    for folder, pin, metadata in sources:
        index = verified(Path(folder)/"map.json", pin)
        require(index["kind"] == "regional-near-map" and index["inspectionOnly"]
                and index["integration"] == revision, "Different map")
        for row in index["results"]:
            key = row["sector"]
            require(key in tiles and key in manifest["sectors"] and key not in seen, "Foreign or repeated sector")
            seen.add(key)
            if row["status"] == "applied":
                entry = export_tile(Path(folder), Path(metadata), row, manifest, tiles[key], corridor)
                if entry:
                    result.append(entry)
    return dict(kind="regional-playable-facades", schemaVersion=1, visualOnly=True,
                integration=revision, catalog=world["revision"], tiles=sorted(result, key=lambda t: t["id"]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--integration", type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--source", nargs=3, action="append", metavar=("MAP", "REVISION", "WALLS"), required=True)
    parser.add_argument("--out", type=Path, help="Write both files to a fresh staging directory")
    parser.add_argument("--optional", action="store_true", help="Skip maps without corridor wall edits")
    parser.add_argument("--web", type=Path, required=True)
    args = parser.parse_args()
    root = args.web/"public/corredor"
    result = build(args.integration, args.revision, root, args.source)
    if not result["tiles"] and args.optional:
        print("No reviewed corridor walls")
        raise SystemExit(0)
    require(result["tiles"], "No reviewed corridor walls")
    data = encoded(result)
    require(len(data) <= 2*1024**2, "Corridor detail budget exceeded")
    pin = dict(sha256=digest(data), bytes=len(data), maps=sorted(pin for _, pin, _ in args.source))
    if args.out:
        args.out.mkdir()
    ((args.out or root)/"reviewed.json.gz").write_bytes(gzip.compress(data, mtime=0))
    ((args.out or args.web/"src/corridor")/"reviewed-pin.json").write_text(json.dumps(pin, indent=2)+"\n")
