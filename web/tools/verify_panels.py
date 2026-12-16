"""Independently check projected GLB coverage, door anchors and both LODs."""
import gzip
import json
from pathlib import Path
import struct

import numpy as np
from shapely import box, union_all

ASSETS = Path(__file__).resolve().parents[1] / "public/assets"
EPSILON = 0.0001  # 0.1 mm, allowing for float32 positions at the map edges


def unpack(payload):
    data = gzip.decompress(payload)
    end = 20 + struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:end])

    def accessor(index):
        attr = doc["accessors"][index]
        view = doc["bufferViews"][attr["bufferView"]]
        dtype = np.dtype({5126: "<f4", 5123: "<u2", 5125: "<u4"}[attr["componentType"]])
        return np.frombuffer(data, dtype, view["byteLength"] // dtype.itemsize,
                             end + 8 + view["byteOffset"])

    meshes = []
    for prim in doc["meshes"][0]["primitives"]:
        pos = accessor(prim["attributes"]["POSITION"]).reshape(-1, 3)
        ids = accessor(prim["indices"]).reshape(-1, 3)
        meshes.append((doc["materials"][prim["material"]]["name"], pos[ids]))
    return doc["extras"]["panels"], meshes


def verify(payload, doors):
    panels, meshes = unpack(payload)
    shifts, offsets = [], []
    for panel in panels:
        origin, end, _, top = np.array(panel["cut"])
        width, height = np.linalg.norm(end-origin), np.linalg.norm(top-origin)
        right = (end-origin) / width
        up = np.array([0., 1., 0.])
        basis = np.array([right, up, np.cross(right, up)]).T
        expected = box(0, 0, width, height)
        levels = []
        for level in ("near", "far"):
            areas, openings = [], []
            for r in panel[level]:
                name, triangles = meshes[r["primitive"]]
                start = r["firstTriangle"]
                faces = (triangles[start:start+r["count"]] - origin) @ basis
                # The sector writer emits two triangles per rectangular quad.
                # Do not let a protruding fitting conceal a missing wall.
                for quad in faces.reshape(-1, 6, 3):
                    if np.ptp(quad[:, 2]) > EPSILON:
                        continue
                    z = quad[:, 2].mean()
                    pane = name in ("wood", "glass")
                    if abs(z) > EPSILON and not (pane and abs(z+.13) < EPSILON):
                        continue
                    x, y = quad[:, :2].min(axis=0)
                    x2, y2 = quad[:, :2].max(axis=0)
                    areas.append(box(x, y, x2, y2))
                    if pane and y2-y > .5:
                        openings.append([x, y, x2, y2])
                        if name == "wood":
                            a, b, h = doors[panel["door"]][:3]
                            entry = origin + right*(x+x2)/2
                            offsets.append(np.linalg.norm(entry-[a, h, -b]))
            if not union_all(areas).buffer(EPSILON).covers(expected):
                raise ValueError(f"Open seam on {panel['building']} at {level}")
            if len(openings) != len(panel["features"]):
                raise ValueError(f"Opening count changed on {panel['building']} at {level}")
            levels.append(np.array(openings))
        shifts.extend(np.max(np.abs(levels[0]-levels[1]), axis=1))
    if max(shifts) > EPSILON or max(offsets, default=0) > .36:
        raise ValueError("Displaced opening or municipal access")
    if len(offsets) != 2*sum(p["door"] is not None for p in panels):
        raise ValueError("Missing access in GLB")
    print(f"{len(panels)} closed fronts, {len(shifts)} openings, max LOD shift {max(shifts):.6f} m, "
          f"{len(offsets)//2} entries, max offset {max(offsets, default=0):.4f} m")


if __name__ == "__main__":
    details = json.loads((ASSETS/"props.json").read_text())["bdetails"]
    verify((ASSETS/"panels.bin").read_bytes(), details["doors"])
