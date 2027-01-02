"""Blender 4.3 offline finish for the standard GT. Run from web/ after hero.mjs:
blender -b -t 1 --factory-startup --python-exit-code 1 -P tools/babylon/gt_spokes.py -- public/models/hero-sedan.glb
"""
import json
import sys
from math import cos, sin, tau
from pathlib import Path
from struct import pack_into, unpack_from

import bpy


def fork(angle, hand, faces):
    # Axle space, +Z outwards. Radius, half spread, half width and crown
    # (mm except spread in radians). Tuck the inner end under the hub.
    sections = [
        (55, .197, 10.5, 91),
        (63, .178, 11, 91),
        (82, .132, 10.5, 85),
        (103, .096, 9.5, 80),
        (122, .084, 9, 79),
        (140, .096, 8, 82),
        (166, .128, 7.5, 89),
        (199, .164, 8, 96),
        (219, .180, 10, 97),
        (230, .190, 14, 92),
    ]
    vertices = []
    # Each of the three strips has its own normals at the creases.
    for side, depth in [(-1, 0), (1, 0), (1, 0), (1, 19), (-1, 0), (-1, 19)]:
        for r, spread, width, crown in sections:
            a = angle + hand * spread + side * width / r
            z = crown - depth - (3 if side == hand else 0)
            vertices.append((r * cos(a) / 1000, r * sin(a) / 1000, z / 1000))
    mesh = bpy.data.meshes.new("GT split spoke")
    mesh.from_pydata(vertices, [], faces, shade_flat=False)
    mesh.update()
    if mesh.validate() or min(p.area for p in mesh.polygons) <= 0:
        raise ValueError("Invalid spoke")
    return mesh


def finish(path):
    # Keep the production packing, including all unrelated streams and
    # padding, rather than re-exporting the entire car with a new hierarchy.
    data = bytearray(path.read_bytes())
    size, = unpack_from("<I", data, 12)
    doc = json.loads(data[20:20 + size])
    node = next(n for n in doc["nodes"] if n.get("name") == "alloy")
    prim, = doc["meshes"][node["mesh"]]["primitives"]

    def offset(index, count, component, stride):
        acc = doc["accessors"][index]
        view = doc["bufferViews"][acc["bufferView"]]
        if (acc["count"], acc["componentType"], view.get("byteStride", 2)) != (count, component, stride):
            raise ValueError("Unexpected GT alloy layout")
        return 28 + size + view["byteOffset"] + acc.get("byteOffset", 0)

    pos, normal = [offset(prim["attributes"][key], 1722, 5126, 12) for key in ("POSITION", "NORMAL")]
    idx = offset(prim["indices"], 4524, 5123, 2)
    # Rim, rotor, hub and vents precede five pairs with a bolt after each
    # first spoke. The original triangles are reused without reindexing.
    for pair in range(5):
        for hand in (-1, 1):
            first = 922 + pair * 160 + (100 if hand == 1 else 0)
            start = 848 + pair * 132 + (78 if hand == 1 else 0)
            faces = [tuple(i - first for i in unpack_from("<3H", data, idx + 6 * t))
                     for t in range(start, start + 54)]
            if set(sum(faces, ())) != set(range(60)):
                raise ValueError("Unexpected spoke topology")
            mesh = fork(tau * (pair + .5) / 5, hand, faces)
            for v in mesh.vertices:
                pack_into("<3f", data, pos + 12 * (first + v.index), *v.co)
                pack_into("<3f", data, normal + 12 * (first + v.index), *v.normal)
    # Recompute accessor bounds after shaping the flanks. Keep the binary
    # payload and all its relative offsets unchanged.
    acc = doc["accessors"][prim["attributes"]["NORMAL"]]
    columns = list(zip(*(unpack_from("<3f", data, normal + 12 * i) for i in range(acc["count"]))))
    acc["min"] = list(map(min, columns))
    acc["max"] = list(map(max, columns))
    header = json.dumps(doc, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    data[20:20 + size] = header
    pack_into("<II", data, 8, len(data), len(header))
    path.write_bytes(data)


finish(Path(sys.argv[sys.argv.index("--") + 1]))
