"""Inspect all Rivera GLBs and check the geometry against the pre-review commit."""

import json
import logging
import struct
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[2]
OUTPUT = REPO / "docs/art/technical/rivera/finishes"
BASE = "c108cddf26a4586b400b2da62a92386c7670fa4a"
REVISED = (
    "awnings",
    "balconies",
    "entrances",
    "fences",
    "garages",
    "sidewalks",
    "stops",
    "windows",
)


def original(path):
    return subprocess.check_output(
        ["git", "show", f"{BASE}:{path.relative_to(REPO)}"], cwd=REPO
    )


def decode(data):
    magic, version, size, length = struct.unpack_from("<4sIII", data)
    assert (magic, version, size) == (b"glTF", 2, len(data))
    return json.loads(data[20 : 20 + length]), data[28 + length :]


def attributes(doc, blob):
    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            for key, idx in {"indices": prim["indices"], **prim["attributes"]}.items():
                a = doc["accessors"][idx]
                view = doc["bufferViews"][a["bufferView"]]
                start = view.get("byteOffset", 0)
                yield key, blob[start : start + view["byteLength"]]


def inspect_family(folder):
    triangles = [0, 0, 0]
    primitives = [0, 0, 0]
    models = list(folder.glob("*.glb"))
    files = [*models, *folder.glob("*.png")]
    size = sum(p.stat().st_size for p in files)
    baseline = 0
    for path in files:
        if path.name == "normal.png" and folder.name in REVISED:
            continue
        old = original(path)
        baseline += len(old)
        if path.suffix != ".glb":
            continue
        doc, blob = decode(path.read_bytes())
        previous, source = decode(old)
        assert (
            doc["meshes"] == previous["meshes"] and doc["nodes"] == previous["nodes"]
        ), path
        assert doc["accessors"] == previous["accessors"], path
        for (key, new), (name, prior) in zip(
            attributes(doc, blob), attributes(previous, source), strict=True
        ):
            assert key == name
            if key == "TEXCOORD_0" and folder.name in ("garages", "fences"):
                continue
            assert new == prior, (path, key)
        for image in doc["images"]:
            assert (folder / image["uri"]).is_file(), path
        if folder.name in REVISED:
            material = doc["materials"][0]
            normal = material.pop("normalTexture")
            assert (
                doc["images"][doc["textures"][normal["index"]]["source"]]["uri"]
                == "normal.png"
            )
            assert doc["materials"] == previous["materials"], path
        lod = int(path.stem[-1])
        for mesh in doc["meshes"]:
            for prim in mesh["primitives"]:
                triangles[lod] += doc["accessors"][prim["indices"]]["count"] // 3
                primitives[lod] += 1
    return {
        "models": len(models),
        "triangles": triangles,
        "primitives": primitives,
        "bytes": size,
        "baseline": baseline,
        "delta": size - baseline,
    }


def main():
    logging.basicConfig(level=logging.INFO)
    result = {
        p.name: inspect_family(p)
        for p in sorted({f.parent for f in ROOT.rglob("*.glb")})
    }
    (OUTPUT / "inventory.json").write_text(
        json.dumps(result, indent=2, sort_keys=True) + "\n"
    )
    for key in ("models", "baseline", "bytes", "delta"):
        logging.getLogger(__name__).info(
            "%s total %s, revised %s",
            key,
            sum(d[key] for d in result.values()),
            sum(result[f][key] for f in REVISED),
        )


if __name__ == "__main__":
    main()
