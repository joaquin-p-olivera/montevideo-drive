"""Rebind the two F0-58 atlases to the original Buceo body, face and motion."""

import json
import logging
import struct
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[2] / "web/public/models/buceo/rocketbox/civilian.glb"


class Input:
    def __init__(self, path):
        raw = path.read_bytes()
        size = struct.unpack_from("<I", raw, 12)[0]
        self.doc = json.loads(raw[20 : 20 + size])
        self.binary = raw[28 + size :]
        self.parts = self.doc["meshes"][0]["primitives"]

    def view(self, i):
        v = self.doc["bufferViews"][i]
        start = v.get("byteOffset", 0)
        return self.binary[start : start + v["byteLength"]]

    def read(self, idx):
        a = self.doc["accessors"][idx]
        return np.frombuffer(
            self.view(a["bufferView"]),
            {5126: "f", 5121: "B", 5123: "H"}[a["componentType"]],
        ).reshape(a["count"], -1)

    def attribute(self, i, name):
        return self.read(self.parts[i]["attributes"][name])


def export(style):
    base = Input(SOURCE)
    suit = Input(HERE.parent / f"{style}-0.glb")
    doc = base.doc
    assert len(doc["skins"][0]["joints"]) == 80
    binary = bytearray()
    views = []
    accessors = []

    def view(payload):
        views.append({"buffer": 0, "byteOffset": len(binary), "byteLength": len(payload)})
        binary.extend(payload)
        binary.extend(bytes(-len(binary) % 4))
        return len(views) - 1

    def accessor(array, kind, ctype=5126):
        info = {
            "bufferView": view(array.tobytes()),
            "type": kind,
            "componentType": ctype,
            "count": len(array),
        }
        if kind == "VEC3":
            info.update(min=array.min(0).tolist(), max=array.max(0).tolist())
        accessors.append(info)
        return len(accessors) - 1

    positions = np.concatenate([base.attribute(i, "POSITION") for i in range(2)])
    normals = np.concatenate([base.attribute(i, "NORMAL") for i in range(2)])
    joints = np.concatenate([base.attribute(i, "JOINTS_0") for i in range(2)])
    weights = np.concatenate([base.attribute(i, "WEIGHTS_0") for i in range(2)])
    uv = suit.attribute(0, "TEXCOORD_0")
    # LOD0 retained source vertex order. Guard against a regenerated UV layout.
    offset = 0
    for i in range(2):
        chart = base.attribute(i, "TEXCOORD_0").copy()
        chart[:, 0] = (chart[:, 0] + i) / 2
        np.testing.assert_allclose(uv[offset : offset + len(chart)], chart)
        offset += len(chart)
    if style == "scarf":
        # Undo the reduced rig's +X facing and collar height correction.
        collar = suit.attribute(0, "POSITION")[offset:][:, [2, 1, 0]].copy()
        collar[:, 0] *= -1
        collar[:, 1] = np.interp(
            collar[:, 1], [0.909, 1.394, 1.765], [0.895, 1.428, 1.8095901]
        )
        cn = suit.attribute(0, "NORMAL")[offset:][:, [2, 1, 0]].copy()
        cn[:, 0] *= -1
        positions = np.vstack([positions, collar])
        normals = np.vstack([normals, cn])
        neck = np.clip((collar[:, 1] - 1.445) / 0.145, 0, 1)
        joints = np.vstack([joints, np.tile(np.uint8([3, 4, 0, 0]), (len(neck), 1))])
        weights = np.vstack(
            [weights, np.column_stack([1 - neck, neck, neck * 0, neck * 0])]
        )
    np.testing.assert_allclose(weights.sum(1), 1, atol=1e-5)
    assert len(positions) == len(uv)
    attrs = {
        "POSITION": accessor(positions, "VEC3"),
        "NORMAL": accessor(normals, "VEC3"),
        "TEXCOORD_0": accessor(uv, "VEC2"),
        "JOINTS_0": accessor(joints, "VEC4", 5121),
        "WEIGHTS_0": accessor(weights, "VEC4"),
    }
    indices = suit.read(suit.parts[0]["indices"])
    assert indices.max() < len(positions)
    doc["meshes"] = [
        {
            "primitives": [
                {
                    "attributes": attrs,
                    "indices": accessor(indices, "SCALAR", 5123),
                    "material": 0,
                }
            ]
        }
    ]
    remap = {}

    def copy_stream(i):
        if i not in remap:
            entry = doc["accessors"][i].copy()
            entry["bufferView"] = view(base.view(entry["bufferView"]))
            remap[i] = len(accessors)
            accessors.append(entry)
        return remap[i]

    skin = doc["skins"][0]
    skin["inverseBindMatrices"] = copy_stream(skin["inverseBindMatrices"])
    for clip in doc["animations"]:
        for sampler in clip["samplers"]:
            for key in ("input", "output"):
                sampler[key] = copy_stream(sampler[key])
    for key in ("materials", "textures", "images"):
        doc[key] = suit.doc[key]
    for image in doc["images"]:
        image["bufferView"] = view(suit.view(image["bufferView"]))
    doc["asset"]["copyright"] = (
        "Microsoft Rocketbox (c) 2020 Microsoft, MIT. Wardrobe by Montevideo Drive."
    )
    doc.update(
        accessors=accessors, bufferViews=views, buffers=[{"byteLength": len(binary)}]
    )
    meta = json.dumps(doc, separators=(",", ":"), allow_nan=False).encode()
    meta += b" " * (-len(meta) % 4)
    path = HERE / f"{style}.glb"
    path.write_bytes(
        struct.pack(
            "<4sIII4s", b"glTF", 2, 28 + len(meta) + len(binary), len(meta), b"JSON"
        )
        + meta
        + struct.pack("<I4s", len(binary), b"BIN\0")
        + binary
    )
    logging.getLogger(__name__).info(
        "%s: %d triangles, %d bytes", style, len(indices) // 3, path.stat().st_size
    )


def main():
    logging.basicConfig(level=logging.INFO)
    for style in ["jacket", "scarf"]:
        export(style)


if __name__ == "__main__":
    main()
