"""Short-range ambient occlusion in the fitted pose. Run via bake-cast.mjs."""
import base64, gzip
import json
import math
import sys
from pathlib import Path

from mathutils import Vector
from mathutils.bvhtree import BVHTree

root = Path(__file__).resolve().parent
pages = json.loads((root / "cast.json").read_text())
samples = []
for i in range(48):
    angle = i * 2.39996323
    radius = math.sqrt((i + 0.5) / 48)
    samples.append(Vector((radius * math.cos(angle), radius * math.sin(angle),
                           math.sqrt(1 - radius ** 2))))


def bake(parts):
    vertices, faces = [], []
    for part in parts:
        offset = len(vertices)
        vertices.extend(part["points"])
        ids = part["indices"]
        faces.extend(tuple(offset + k for k in ids[i:i+3]) for i in range(0, len(ids), 3))
    tree = BVHTree.FromPolygons(vertices, faces, all_triangles=True)
    values = bytearray()
    for point, normal in zip(vertices, parts[0]["normals"]):
        axis = Vector(normal).normalized()
        origin = Vector(point) + axis * .002
        rotation = Vector((0, 0, 1)).rotation_difference(axis)
        shade = 0
        for ray in samples:
            distance = tree.ray_cast(origin, rotation @ ray, .12)[3]
            if distance is not None:
                shade += (1 - distance / .12) ** 2
        values.append(round(255 * (1 - min(.62, 1.16 * shade / len(samples)))))
    return values


output = {}
for page in pages:
    for actor in page["actors"]:
        path = Path(sys.argv[-1]) / (actor["key"] + ".json")
        data = bake(json.loads(path.read_text()))
        print(actor["name"], len(data), min(data), sum(data)//len(data), flush=True)
        output[actor["key"]] = base64.b64encode(data).decode()
(root / "occlusion.json.gz").write_bytes(gzip.compress(json.dumps(output).encode(), mtime=0))
