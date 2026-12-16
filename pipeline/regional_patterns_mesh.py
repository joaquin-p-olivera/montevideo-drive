"""Inspection geometry layered on the regional PBR wall exporter."""
import numpy as np

from regional_pbr import facade
from regional_pbr_glb import Sector
from regional_world import digest


def detail(sector, wall):
    base = np.array(wall["baseLocal"])
    wid = wall["wallId"]
    width, height = wall["sizeM"]
    stone = ("concrete", [.76, .735, .68])
    metal = ("metal", wall["architecture"]["accentSRGB"])
    plaster = (wall["material"], wall["tintSRGB"])

    def box(material, x, y, z, w, h, depth):
        # z is the street-facing plane. Clockwise wrapping would invert the normals.
        p = base + [x, y, z]
        u, v, d = np.diag([w, h, depth])
        for a, r, t in [(p, u, v), (p+u-d, -u, v), (p-d, d, v),
                        (p+u, -d, v), (p+v, u, -d), (p-d, u, d)]:
            sector.quad(wid, *material, a, r, t, (0., 0.))

    # End returns give detached panels a visible edge in oblique views.
    for x in (0, width-.055):
        box(plaster, x, 0., -.002, .055, height, .24)
    for opening in wall["openings"]:
        x, y, w, h = opening["rectM"]
        if opening["kind"] == "window":
            if h > 1.24:
                box(metal, x+.06, y+h*.67, -.04, w-.12, .036, .042)
            box(stone, x-.065, y+h+.014, .068, w+.13, .073, .068)
        else:
            for offset in (.17, .50):
                box(metal, x+.12, y+h*offset, -.057, w-.36, .045, .073)
    for balcony in wall["balconies"]:
        x, y, w, d = (balcony[k] for k in ("x", "level", "span", "depthM"))
        # Seat the slab just under the sill to avoid coplanar top faces.
        box(stone, x, y-.15, d, w, .146, d)
        box(stone, x-.018, y-.055, d+.02, w+.036, .055, .05)
        for level in (.11, .82, 1.01):
            box(metal, x, y+level, d-.015, w, .038, .055)
            for side in (x, x+w-.04):
                box(metal, side, y+level, d-.07, .04, .038, d-.07)
        for xx in np.linspace(x, x+w-.025, int(w/.135)+1):
            box(metal, xx, y-.006, d-.03, .025, 1.016, .025)
        for side in (x, x+w-.025):
            for zz in np.linspace(.10, d-.14, 5):
                box(metal, side, y-.006, zz, .025, 1.016, .025)


def export(folder, walls):
    tile = {"id": "inspection", "walls": walls, "lods": {}}
    for name in ("near", "far"):
        sector = Sector()
        for wall in walls:
            facade(sector, wall, name == "near")
            if name == "near":
                detail(sector, wall)
        blob, stats, ranges = sector.pack(compact=True)
        for wall in walls:
            wall["ranges"][name] = ranges[wall["wallId"]]
        path = f"inspection-{name}.glb"
        (folder/path).write_bytes(blob)
        tile["lods"][name] = {**stats, "path": path, "sha256": digest(blob)}
    return tile
