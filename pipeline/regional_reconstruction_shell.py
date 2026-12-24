"""Clip the backing shell under each detailed facade, preserving roof and side fragments."""
from collections import defaultdict

import numpy as np

from regional_seams import primitives
from regional_urban import write_glb
from regional_world import digest, glb_json, require


def split(poly, distance):
    """Split a convex polygon, interpolating positions on the original triangle plane."""
    signed = poly @ distance[:3]+distance[3]
    inside, outside = [], []
    for i, v in enumerate(poly):
        a, b = signed[i-1], signed[i]
        if (a < 0) != (b < 0):
            hit = poly[i-1]+(v-poly[i-1])*(a/(a-b))
            inside.append(hit)
            outside.append(hit)
        (inside if b >= 0 else outside).append(v)
    return np.asarray(inside), np.asarray(outside)


def clip(triangles, wall):
    base, right = np.array(wall["baseLocal"]), np.array(wall["right"])
    up = np.array([0., 1., 0.])
    normal = np.cross(right, up)
    width, height = wall["sizeM"]
    relative = triangles-base
    selected = (np.abs(relative @ normal).max(axis=1) <= .015)
    planes = []
    for axis, extent in ((right, width), (up, height)):
        coords = relative @ axis
        selected &= (coords.max(axis=1) > 0) & (coords.min(axis=1) < extent)
        planes.extend([np.append(axis, -base @ axis), np.append(-axis, base @ axis+extent)])
    if not selected.any():
        return triangles
    fragments = []
    for poly in triangles[selected]:
        for plane in planes:
            poly, outside = split(poly, plane)
            for i in range(1, len(outside)-1):
                tri = outside[[0, i, i+1]].astype("<f4")
                if np.linalg.norm(np.cross(tri[1]-tri[0], tri[2]-tri[0])) > 1e-7:
                    fragments.append(tri)
            if len(poly) < 3:
                break
    return np.concatenate([triangles[~selected], np.asarray(fragments).reshape(-1, 3, 3)])


def cut_shell(data, walls, path):
    doc = glb_json(data)
    meshes = primitives(data)
    plans = defaultdict(list)
    for wall in walls:
        plans[wall["buildingId"]].append(wall)
    require(plans.keys() <= meshes.keys(), "Missing facade shell")
    parts = []
    for node in doc.get("nodes", []):
        key = node["name"]
        vertices, faces = meshes[key]
        if key in plans:
            tris = vertices[faces]
            for wall in plans[key]:
                tris = clip(tris, wall)
            require(len(tris), "Empty building shell")
            vertices = tris.reshape(-1, 3)
            faces = np.arange(len(vertices)).reshape(-1, 3)
        primitive = doc["meshes"][node["mesh"]]["primitives"][0]
        color = doc["materials"][primitive["material"]]["pbrMetallicRoughness"]["baseColorFactor"]
        parts.append(dict(id=key, v=vertices, f=faces, color=color))
    write_glb(path, parts)
    result = path.read_bytes()
    require(primitives(result).keys() == meshes.keys(), "Changed building ownership")
    return dict(path=path.name, sha256=digest(result), sourceSha256=digest(data), bytes=len(result))
