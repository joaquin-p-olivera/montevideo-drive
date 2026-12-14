"""Convert Roofer CityJSONSeq output to triangle meshes for Blender (JSON) and Unreal/Blender (GLB).

Walls get UVs in meters (u along the wall, v above the building's ground) so the facade shader can place floors/windows.
Usage: python3 cityjson_to_mesh.py <city.jsonl> <lod> <out_prefix>
"""
import json
import logging
import sys

import mapbox_earcut as earcut
import numpy as np
import trimesh

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("cj2mesh")

import os

import config  # noqa: E402

SCENE = os.environ.get("SCENE_JSON", str(config.WORK_DIR / "scene.json"))
COLORS = {"RoofSurface": [196, 120, 92, 255], "WallSurface": [232, 226, 214, 255], "GroundSurface": [120, 120, 120, 255]}


def triangulate(ring_pts, holes):
    """Earcut a planar 3D polygon by projecting it onto its dominant plane."""
    pts = np.vstack([ring_pts] + holes)
    normal = np.zeros(3)
    for i in range(len(ring_pts)):  # Newell's method
        a, b = ring_pts[i], ring_pts[(i + 1) % len(ring_pts)]
        normal += [(a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1])]
    drop = int(np.argmax(np.abs(normal)))
    p2 = np.delete(pts, drop, axis=1)
    ends = np.cumsum([len(ring_pts)] + [len(h) for h in holes]).astype(np.uint32)
    tris = earcut.triangulate_float64(p2, ends).reshape(-1, 3)
    # dropping an axis can mirror the polygon, so earcut's winding may not match the face normal: fix per triangle
    if len(tris):
        t = pts[tris]
        tn = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        flip = tn @ normal < 0
        tris[flip] = tris[flip][:, ::-1]
    return pts, tris, normal


def wall_uv(pts, normal, ground):
    """u = meters along the wall's horizontal direction, v = meters above building ground."""
    n = normal / (np.linalg.norm(normal) + 1e-12)
    d = np.cross([0, 0, 1], n)
    d = d / (np.linalg.norm(d) + 1e-12)
    return np.column_stack([pts @ d, pts[:, 2] - ground])


def read_features(path, lod):
    """Yield (id, attributes, list of (semantic, rings as Nx3 arrays)) per building."""
    with open(path) as f:
        header = json.loads(f.readline())
        scale, translate = np.array(header["transform"]["scale"]), np.array(header["transform"]["translate"])
        for line in f:
            feat = json.loads(line)
            verts = np.array(feat["vertices"]) * scale + translate
            attrs = {}
            surfaces = []
            for obj in feat["CityObjects"].values():
                attrs.update(obj.get("attributes", {}))
                for geom in obj.get("geometry", []):
                    if str(geom.get("lod")) != lod:
                        continue
                    sem = geom.get("semantics", {})
                    sem_types = [s["type"] for s in sem.get("surfaces", [])]
                    shells = geom["boundaries"] if geom["type"] == "Solid" else [geom["boundaries"]]
                    values = sem.get("values", [])
                    for si, shell in enumerate(shells):
                        vals = values[si] if values and isinstance(values[0], list) else values
                        for fi, face in enumerate(shell):
                            stype = sem_types[vals[fi]] if vals and vals[fi] is not None else "WallSurface"
                            surfaces.append((stype, [verts[r] for r in face]))
            yield feat["id"], attrs, surfaces


def main():
    path, lod, out_prefix = sys.argv[1], sys.argv[2], sys.argv[3]
    origin = np.array(json.load(open(SCENE))["origin_epsg5382"])
    buildings, glb_parts = [], []
    for bid, attrs, surfaces in read_features(path, lod):
        if not surfaces:
            continue
        allz = np.concatenate([np.asarray(r[0])[:, 2] for _, r in surfaces])
        ground_faces = [np.asarray(r[0])[:, 2].mean() for s, r in surfaces if s == "GroundSurface"]
        ground = min(ground_faces) if ground_faces else allz.min()
        V, F, UV, M, C = [], [], [], [], []
        for stype, rings in surfaces:
            outer = np.asarray(rings[0]) - origin
            holes = [np.asarray(h) - origin for h in rings[1:]]
            pts, tris, normal = triangulate(outer, holes)
            if len(tris) == 0:
                continue
            k = len(V)
            V.extend(pts.tolist())
            F.extend((tris + k).tolist())
            if stype == "WallSurface":
                UV.extend(wall_uv(pts, normal, ground - origin[2]).tolist())
                M.extend([0] * len(tris))
            else:
                UV.extend(pts[:, :2].tolist())
                M.extend([1 if stype == "RoofSurface" else 2] * len(tris))
            C.extend([COLORS.get(stype, COLORS["WallSurface"])] * len(tris))
        if not F:
            continue
        height = float(allz.max() - ground)
        buildings.append({"id": bid, "height": round(height, 2), "ground": round(float(ground - origin[2]), 2),
                          "v": np.round(V, 3).tolist(), "f": F, "uv": np.round(UV, 3).tolist(), "m": M})
        mesh = trimesh.Trimesh(np.array(V), np.array(F), process=False)
        mesh.visual.face_colors = np.array(C, np.uint8)
        glb_parts.append(mesh)
    with open(f"{out_prefix}.json", "w") as f:
        json.dump({"lod": lod, "origin_epsg5382": origin.tolist(), "buildings": buildings}, f)
    scene_mesh = trimesh.util.concatenate(glb_parts)
    scene_mesh.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2, [1, 0, 0]))  # glTF is Y-up
    scene_mesh.export(f"{out_prefix}.glb")
    hs = sorted(b["height"] for b in buildings)
    log.info("LoD %s: %d buildings, %d triangles, heights min/median/max %.1f/%.1f/%.1f m",
             lod, len(buildings), sum(len(b["f"]) for b in buildings), hs[0], hs[len(hs) // 2], hs[-1])


if __name__ == "__main__":
    main()
