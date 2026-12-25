"""Inspection geometry for street landmarks and selected facade variants."""
import math

import numpy as np

from regional_pbr import UP, facade
from regional_pbr_glb import Sector
from regional_world import require


def facades(walls):
    sector = Sector()
    for wall in walls:
        facade(sector, wall, True)
    return sector.pack(compact=True)


def street(item, origin, frames):
    """Use the fitted center and native elevation. Dimensions are bounded priors."""
    key, kind = item["id"], item["kind"]
    x, y, z = np.subtract(item["position"], origin)
    ground = item["groundZ"]-origin[2]
    base = np.array([x, ground, -y], dtype=float)
    eye = np.mean([frames[s.split("/")[0]]["pose"]["position"] for s in item["support"]], axis=0)
    normal = np.array([eye[0]-x, 0., y-eye[1]])
    require(np.linalg.norm(normal) > .1, "Ambiguous camera orientation")
    normal /= np.linalg.norm(normal)
    right = np.cross(UP, normal)
    support = item.get("surface", {})
    if "downhillXY" in support:
        dx, dy = support["downhillXY"]
        normal = np.array([dx, 0., -dy])
        right = np.cross(UP, normal)
    elif "acrossXY" in support:
        dx, dy = support["acrossXY"]
        right = np.array([dx, 0., -dy])
        normal = np.cross(right, UP)
    mesh = Sector()
    gray, dark = [.38, .4, .42], [.095, .1, .11]

    def box(center, a, b, c, color, material="metal"):
        for u, v, w in ((a, b, c), (b, c, a), (c, a, b)):
            mesh.quad(key, material, color, center+(w-u-v)/2, u, v, (0., 0.))
            mesh.quad(key, material, color, center-(w+u+v)/2, v, u, (0., 0.))

    if kind in ("signal", "sign"):
        size = float(np.clip(item["spanM"], .4, 1.3))
        width = size * (.42 if kind == "signal" else .85)
        dx, dy = support.get("postOffsetXY", (0., 0.))
        base += np.array([dx, 0., -dy])
        center = base+UP*(z-ground)
        box((base+center)/2, right*.075, center-base, normal*.075, gray)
        box(center+normal*.09, right*width, UP*size, normal*.09, dark)
        if kind == "signal":
            # Neutral lenses convey no current phase or pedestrian priority.
            for i in (-1, 0, 1):
                box(center+normal*.15+UP*(i*size*.305), right*size*.21, UP*size*.21, normal*.04, gray)
        else:
            box(center+normal*.14, right*(width-.055), UP*(size-.055), normal*.02, [.73,.74,.72])
    elif kind == "crossing":
        length = support.get("paintLengthM", float(np.clip(item["spanM"], 2.5, 7.5)))
        count = max(4, round(length/.65))
        for i in range(count):
            box(base+UP*.055+right*((i-(count-1)/2)*length/count), right*.31, UP*.012,
                normal*2.4, [.88,.88,.82], "concrete")
    else:
        require(kind == "curb-ramp", "Unsupported street type")
        width = float(np.clip(item["spanM"], .95, 1.8))
        slope = math.atan(.12/1.5)
        rise = UP*math.cos(slope)+normal*math.sin(slope)
        run = normal*math.cos(slope)-UP*math.sin(slope)
        box(base+UP*.087, right*width, rise*.05, run*1.5, [.65,.61,.54], "concrete")
    return mesh.pack(compact=True)[0]
