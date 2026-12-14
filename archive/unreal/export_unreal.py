"""Package the Buceo demo for Unreal Engine 5.x: GLB meshes, ortho texture, heightmap, instance list, README.

Coordinates: local meters, x = east, y = north, z = up, origin = demo center at sea level (see origin.json).
GLB files are written in glTF convention (Y-up): (x, z, -y).
"""
import csv
import json
import logging
import math
import os
import shutil

import numpy as np
import trimesh
from PIL import Image

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("export")

D = "/home/claude/gis/demo/out"
SPECIES_COLORS = {  # leaf colors (linear RGB) used by the Unreal setup script
    "Fresno americano": [0.12, 0.24, 0.06], "Fresno europeo": [0.12, 0.24, 0.06], "Paraiso": [0.22, 0.30, 0.07],
    "Parasol de la China": [0.10, 0.21, 0.06], "Tipa": [0.15, 0.26, 0.06], "Jacaranda": [0.33, 0.24, 0.52],
    "Laurel rosa": [0.38, 0.22, 0.26], "Platano": [0.17, 0.28, 0.08], "default": [0.12, 0.23, 0.07]}
PKG = "/home/claude/export/Buceo_Demo_Unreal"
TO_GLTF = trimesh.transformations.rotation_matrix(-np.pi / 2, [1, 0, 0])


def material(name, color, image=None):
    return trimesh.visual.material.PBRMaterial(name=name, baseColorFactor=color, baseColorTexture=image,
                                               metallicFactor=0.0, roughnessFactor=0.85)


def textured(v, f, uv, mat):
    m = trimesh.Trimesh(v, f, process=False)
    m.visual = trimesh.visual.TextureVisuals(uv=uv, material=mat)
    m.apply_transform(TO_GLTF)
    return m


def export_scene(nodes, path):
    scene = trimesh.Scene()
    for name, mesh in nodes:
        scene.add_geometry(mesh, node_name=name, geom_name=name)
    scene.export(path)
    log.info("%s: %d nodes, %.1f MB", os.path.basename(path), len(nodes), os.path.getsize(path) / 1e6)


def ortho_uv(v, size):
    return np.column_stack([(v[:, 0] + size[0] / 2) / size[0], (v[:, 1] + size[1] / 2) / size[1]])


GROUND_FLOOR_H = 3.6
TOWER_MIN_H = 25.0


def wall_uv_per_triangle(v, f):
    """Unshare vertices and give each wall triangle UVs in meters: u along its horizontal direction, v = z."""
    tri = v[f]                                   # (n, 3, 3)
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    d = np.cross(np.array([0.0, 0.0, 1.0]), n)
    d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-12
    verts = tri.reshape(-1, 3)
    u = np.einsum("ij,ij->i", verts, np.repeat(d, 3, axis=0))
    faces = np.arange(len(verts)).reshape(-1, 3)
    return verts, faces, np.column_stack([u, verts[:, 2]])


def slice_walls(v, f, z_cut):
    """Split wall triangles at z_cut into (ground part, upper part) open meshes."""
    mesh = trimesh.Trimesh(v, f, process=False)
    parts = []
    for normal in ((0, 0, -1), (0, 0, 1)):
        try:
            part = trimesh.intersections.slice_mesh_plane(mesh, plane_normal=normal, plane_origin=(0, 0, z_cut), cap=False)
        except Exception:
            part = None
        parts.append(part if part is not None and len(part.faces) else None)
    return parts


def buildings(size, ortho_img):
    """Walls split into ground floor / upper floors (tower or low-rise material), roofs with ortho UVs."""
    lod = json.load(open(f"{D}/buildings_lod22.json"))
    mats = {"ground": material("M_Facade_Ground", [0.35, 0.34, 0.33, 1.0]),
            "low": material("M_Facade_Upper_Low", [0.80, 0.76, 0.68, 1.0]),
            "tower": material("M_Facade_Upper_Tower", [0.85, 0.85, 0.84, 1.0])}
    roof_mat = material("M_Roof_Ortho", [1, 1, 1, 1], ortho_img)
    walls, roofs, refs = [], [], []
    tallest = None
    for b in lod["buildings"]:
        v, f, m = np.array(b["v"]), np.array(b["f"]), np.array(b["m"])
        name = f"BLD_{b['id']}_h{int(round(b['height']))}"
        kind = "tower" if b["height"] >= TOWER_MIN_H else "low"
        wf = f[m == 0]
        if len(wf):
            ground_part, upper_part = slice_walls(v, wf, b["ground"] + GROUND_FLOOR_H)
            for part, mat_key, suffix in ((ground_part, "ground", "G"), (upper_part, kind, "U")):
                if part is None:
                    continue
                vv, ff, uv = wall_uv_per_triangle(np.asarray(part.vertices), np.asarray(part.faces))
                walls.append((f"{name}_{suffix}", textured(vv, ff, uv, mats[mat_key])))
        rf = f[m == 1]
        if len(rf):
            used = np.unique(rf)
            remap = np.full(len(v), -1); remap[used] = np.arange(len(used))
            vv = v[used]
            roofs.append((name, textured(vv, remap[rf], ortho_uv(vv, size), roof_mat)))
        if len(rf):
            refs.append({"name": name, "cx": float(v[:, 0].mean()), "cy": float(v[:, 1].mean())})
        if tallest is None or b["height"] > tallest["height"]:
            tallest = {"name": name, "height": b["height"], "cx": float(v[:, 0].mean()), "cy": float(v[:, 1].mean())}
    export_scene(walls, f"{PKG}/meshes/buildings_walls.glb")
    export_scene(roofs, f"{PKG}/meshes/buildings_roofs.glb")
    picks = {}
    for key, fn in (("max_x", lambda r: r["cx"]), ("min_x", lambda r: -r["cx"]), ("max_y", lambda r: r["cy"]), ("min_y", lambda r: -r["cy"]),
                    ("max_xy", lambda r: r["cx"] + r["cy"]), ("min_xy", lambda r: -r["cx"] - r["cy"])):
        picks[key] = max(refs, key=fn)
    tallest["reference_roofs"] = list({r["name"]: r for r in picks.values()}.values())
    return tallest


def terrain(scene, size, ortho_img):
    """2 m terrain mesh with ortho UVs, plus a 16-bit heightmap for Landscape import."""
    dtm = np.load(f"{D}/dtm.npy")
    paved = np.load(f"{D}/paved.npy")
    # sink terrain under roads/sidewalks (dilated) so the draped street meshes never z-fight with it
    from scipy import ndimage as ndi
    dtm = np.where(ndi.binary_dilation(paved, iterations=3), dtm - 0.45, dtm)
    step = 2  # 0.5 m cells -> 1 m mesh (finer, so the sunk band follows the curbs)
    h = dtm[::step, ::step]
    ny, nx = h.shape
    cell = scene["cell"] * step
    xs = -size[0] / 2 + (np.arange(nx) + 0.5) * cell
    ys = size[1] / 2 - (np.arange(ny) + 0.5) * cell
    gx, gy = np.meshgrid(xs, ys)
    v = np.column_stack([gx.ravel(), gy.ravel(), h.ravel()])
    ii = np.arange(nx * ny).reshape(ny, nx)
    f = np.vstack([np.column_stack([ii[:-1, :-1].ravel(), ii[1:, :-1].ravel(), ii[:-1, 1:].ravel()]),
                   np.column_stack([ii[:-1, 1:].ravel(), ii[1:, :-1].ravel(), ii[1:, 1:].ravel()])])
    export_scene([("TERRAIN", textured(v, f, ortho_uv(v, size), material("M_Terrain_Ortho", [1, 1, 1, 1], ortho_img)))],
                 f"{PKG}/meshes/terrain.glb")
    zmin, zmax = float(dtm.min()), float(dtm.max())
    png = np.round((dtm - zmin) / (zmax - zmin) * 65535).astype(np.uint16)
    Image.fromarray(png).save(f"{PKG}/textures/heightmap_16bit.png")
    return {"heightmap_px": [int(dtm.shape[1]), int(dtm.shape[0])], "heightmap_cell_m": scene["cell"],
            "heightmap_z_min_m": round(zmin, 3), "heightmap_z_max_m": round(zmax, 3),
            "landscape_scale_xy_cm": scene["cell"] * 100, "landscape_scale_z": round((zmax - zmin) * 100 / 512, 4),
            "landscape_location_z_cm": round((zmin + zmax) / 2 * 100, 1)}


def streets():
    s = np.load(f"{D}/street_meshes.npz")
    nodes = []
    for key, name, color in (("road", "ROAD", [0.07, 0.07, 0.07, 1]), ("sidewalk", "SIDEWALK", [0.45, 0.44, 0.41, 1]),
                             ("curb", "CURB", [0.55, 0.54, 0.52, 1])):
        v, t = s[f"{key}_v"], s[f"{key}_t"]
        nodes.append((name, textured(v, t, v[:, :2], material(f"M_{name.title()}", color))))
    sea = np.array([[-60, -1500, -0.05], [1500, -1500, -0.05], [1500, -120, -0.05], [-60, -120, -0.05]])
    nodes.append(("SEA", textured(sea, np.array([[0, 1, 2], [0, 2, 3]]), sea[:, :2] / 10, material("M_Sea", [0.05, 0.09, 0.08, 1]))))
    export_scene(nodes, f"{PKG}/meshes/streets_and_sea.glb")


def instances():
    """CSV for Unreal (DataTable / PCG) + a GLB of simple placeholders at the exact same positions."""
    items = json.load(open(f"{D}/instances.json"))
    with open(f"{PKG}/data/instances.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["Name", "Type", "Kind", "X_east_m", "Y_north_m", "Z_up_m", "Height_m", "Radius_m", "Heading_deg", "Source", "Shelter"])
        for i, it in enumerate(items):
            w.writerow([f"{it['type']}_{i}", it["type"], it.get("kind", ""), it["x"], it["y"], it["z"], it.get("height", ""),
                        round(it.get("radius", 0) or 0, 2), round(math.degrees(it.get("heading", 0.0)), 1), it.get("source", "municipal"),
                        it.get("shelter", "")])
    nodes = []
    for i, it in enumerate(items):
        if it["type"] == "tree":
            h = max(float(it.get("height") or 6), 3.0)
            r = it.get("radius") or min(max(h * 0.4, 1.2), 5.5)
            m = trimesh.creation.icosphere(subdivisions=1, radius=1.0)
            m.apply_scale([r, r, min(r, h * 0.4)])
            m.apply_translation([0, 0, h - min(r, h * 0.4)])
            m = trimesh.util.concatenate([m, trimesh.creation.cylinder(radius=0.15, height=h, sections=6).apply_translation([0, 0, h / 2])])
        elif it["type"] == "lamp":
            m = trimesh.creation.cylinder(radius=0.08, height=9, sections=6).apply_translation([0, 0, 4.5])
        elif it["type"] == "container":
            m = trimesh.creation.box([1.9, 1.15, 1.4]).apply_translation([0, 0, 0.7])
        else:
            m = trimesh.creation.box([3.2, 1.6, 2.5]).apply_translation([0, 0, 1.25])
        m.apply_transform(trimesh.transformations.rotation_matrix(it.get("heading", 0.0), [0, 0, 1]))
        m.apply_translation([it["x"], it["y"], it["z"]])
        m.apply_transform(TO_GLTF)
        nodes.append((f"{it['type'].upper()}_{i}", m))
    export_scene(nodes, f"{PKG}/meshes/props_placeholders.glb")
    return len(items)


def main():
    for sub in ("meshes", "textures", "data", "scripts"):
        os.makedirs(f"{PKG}/{sub}", exist_ok=True)
    scene = json.load(open(f"{D}/scene.json"))
    size = scene["size"]
    shutil.copy(f"{D}/ortho.png", f"{PKG}/textures/ortho_lidar_rgb_25cm.png")
    ortho_img = Image.open(f"{D}/ortho.png").convert("RGB")
    tallest = buildings(size, ortho_img)
    landscape = terrain(scene, size, ortho_img)
    streets()
    n = instances()
    shutil.copy(f"{D}/footprints.gpkg", f"{PKG}/data/footprints_per_parcel.gpkg")
    for src in ("/home/claude/lidar_analysis.py", "/home/claude/gis/demo_pipeline.py", "/home/claude/gis/parcel_footprints.py",
                "/home/claude/gis/cityjson_to_mesh.py", "/home/claude/gis/prep_street.py", "/home/claude/gis/prep_demo_extras.py",
                "/home/claude/gis/export_unreal.py", "/home/claude/blender/build_scene.py", "/home/claude/blender/build_scene_v2.py",
                "/home/claude/blender/build_demo.py"):
        shutil.copy(src, f"{PKG}/scripts/")
    meta = {"origin_epsg5382": scene["origin_epsg5382"], "bbox_epsg5382": scene["bbox_epsg5382"], "axes": "x=east, y=north, z=up (meters)",
            "gltf_axes": "glTF Y-up: (x, z, -y)", "instances": n, **landscape}
    json.dump(meta, open(f"{PKG}/data/origin_and_landscape.json", "w"), indent=2)
    extras = json.load(open(f"{D}/extras.json"))
    config = {"tallest_building": tallest, "cameras": extras["cameras"], "species_colors": SPECIES_COLORS}
    json.dump(config, open(f"{PKG}/data/demo_config.json", "w"), indent=2)
    log.info("Tallest building for axis calibration: %s", tallest)
    log.info("Package metadata: %s", meta)


if __name__ == "__main__":
    main()
