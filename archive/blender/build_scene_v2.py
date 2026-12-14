"""Buceo prototype v2: Roofer LoD2.2 buildings + municipal street surfaces (road/sidewalk/curb) + LiDAR trees.

Real data: building geometry (Roofer from LiDAR + municipal parcels), roof textures (LiDAR RGB ortho), terrain,
road/sidewalk layout (Intendencia WFS), tree positions/sizes. Approximated: facade windows/colors, paving and asphalt
materials, tree shapes, balcony slab depth.

Usage: bvenv/bin/python blender/build_scene_v2.py [preview|final]
"""
import json
import logging
import math
import os
import random
import sys

import bpy
import numpy as np
from shapely.geometry import Polygon
from shapely.geometry.polygon import orient

sys.path.insert(0, "/home/claude/blender")
import build_scene as v1  # noqa: E402  (reuses materials, trees, sky, cameras, render)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("blender-v2")

SCENE_DIR = "/home/claude/blender/scene"
LOD_JSON = "/home/claude/gis/buildings_lod22.json"
OUT_DIR = "/home/claude/blender/renders"


def ortho_by_position(tree, size):
    """Shader nodes: image color sampled by world XY (meters -> 0..1 over the sector)."""
    geo = tree.nodes.new("ShaderNodeNewGeometry")
    add = tree.nodes.new("ShaderNodeVectorMath"); add.operation = "ADD"
    add.inputs[1].default_value = (size / 2, size / 2, 0)
    div = tree.nodes.new("ShaderNodeVectorMath"); div.operation = "DIVIDE"
    div.inputs[1].default_value = (size, size, 1)
    img = tree.nodes.new("ShaderNodeTexImage")
    img.image = bpy.data.images.get("ortho.png") or bpy.data.images.load(os.path.join(SCENE_DIR, "ortho.png"))
    img.extension = "EXTEND"
    tree.links.new(geo.outputs["Position"], add.inputs[0])
    tree.links.new(add.outputs[0], div.inputs[0])
    tree.links.new(div.outputs[0], img.inputs[0])
    return img.outputs["Color"]


def ortho_material(name, size, roughness=0.85):
    """Principled material colored by the LiDAR ortho at each surface point (good for roofs and lots)."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    t = mat.node_tree
    bsdf = t.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = roughness
    t.links.new(ortho_by_position(t, size), bsdf.inputs["Base Color"])
    return mat


def asphalt_material():
    """Dark asphalt with fine noise and subtle patches."""
    mat = bpy.data.materials.new("asphalt")
    mat.use_nodes = True
    t = mat.node_tree
    bsdf = t.nodes["Principled BSDF"]
    noise = t.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 40
    ramp = t.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.035, 0.035, 0.037, 1)
    ramp.color_ramp.elements[1].color = (0.085, 0.084, 0.082, 1)
    t.links.new(noise.outputs["Fac"], ramp.inputs[0])
    t.links.new(ramp.outputs[0], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.92
    return mat


def sidewalk_material():
    """Square paving tiles (~0.4 m), light grey."""
    mat = bpy.data.materials.new("sidewalk")
    mat.use_nodes = True
    t = mat.node_tree
    bsdf = t.nodes["Principled BSDF"]
    uv = t.nodes.new("ShaderNodeUVMap")
    brick = t.nodes.new("ShaderNodeTexBrick")
    brick.offset = 0.0
    brick.inputs["Scale"].default_value = 2.5
    brick.inputs["Brick Width"].default_value = 1.0
    brick.inputs["Row Height"].default_value = 1.0
    brick.inputs["Mortar Size"].default_value = 0.012
    brick.inputs["Color1"].default_value = (0.42, 0.41, 0.39, 1)
    brick.inputs["Color2"].default_value = (0.48, 0.47, 0.44, 1)
    brick.inputs["Mortar"].default_value = (0.25, 0.25, 0.24, 1)
    t.links.new(uv.outputs[0], brick.inputs["Vector"])
    t.links.new(brick.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.8
    return mat


def mesh_from_arrays(name, verts, faces, uvs=None, mat_idx=None):
    """Fast mesh creation from numpy arrays (triangles or quads, uniform size)."""
    mesh = bpy.data.meshes.new(name)
    try:
        nv, nf, k = len(verts), len(faces), faces.shape[1]
        mesh.vertices.add(nv)
        mesh.vertices.foreach_set("co", verts.astype(np.float32).ravel())
        mesh.loops.add(nf * k)
        mesh.loops.foreach_set("vertex_index", faces.astype(np.int32).ravel())
        mesh.polygons.add(nf)
        mesh.polygons.foreach_set("loop_start", np.arange(0, nf * k, k, dtype=np.int32))
        mesh.update(calc_edges=True)
    except Exception as exc:  # older API needs loop_total too: fall back
        log.warning("foreach mesh build failed (%s), using from_pydata", exc)
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(verts.tolist(), [], faces.tolist())
    if uvs is not None:
        layer = mesh.uv_layers.new(name="UVMap")
        loop_v = np.zeros(len(mesh.loops), np.int64)
        mesh.loops.foreach_get("vertex_index", loop_v)
        layer.data.foreach_set("uv", uvs[loop_v].astype(np.float32).ravel())
    if mat_idx is not None:
        mesh.polygons.foreach_set("material_index", mat_idx.astype(np.int32))
    mesh.validate()
    return mesh


def build_ground(street, size):
    """0.25 m terrain grid; sidewalks raised 15 cm (curb forms at the edge); per-cell materials."""
    dtm, cls, cell = street["dtm"], street["cls"], 0.25
    n = dtm.shape[0]
    z = dtm + np.where(cls == 2, 0.15, 0.0) - 0.03
    xs = -size / 2 + (np.arange(n) + 0.5) * cell
    ys = size / 2 - (np.arange(n) + 0.5) * cell
    gx, gy = np.meshgrid(xs, ys)
    verts = np.column_stack([gx.ravel(), gy.ravel(), z.ravel()])
    ii = np.arange(n * n).reshape(n, n)
    faces = np.column_stack([ii[:-1, :-1].ravel(), ii[1:, :-1].ravel(), ii[1:, 1:].ravel(), ii[:-1, 1:].ravel()])
    face_cls = cls[:-1, :-1].ravel()
    mat_idx = np.select([face_cls == 1, face_cls == 2], [1, 2], 0)
    mesh = mesh_from_arrays("ground", verts, faces, uvs=verts[:, :2], mat_idx=mat_idx)
    v1.add_object("ground", mesh, [ortho_material("lots", size, 0.92), asphalt_material(), sidewalk_material()])
    s = 1500
    sur = bpy.data.meshes.new("surround")
    zmin = float(dtm.min()) - 0.4
    sur.from_pydata([(-s, -s, zmin), (s, -s, zmin), (s, s, zmin), (-s, s, zmin)], [], [(0, 1, 2, 3)])
    v1.add_object("surround", sur, [v1.simple_material("surround", (0.10, 0.11, 0.09))])
    log.info("Ground: %d faces (road %d, sidewalk %d)", len(faces), int((mat_idx == 1).sum()), int((mat_idx == 2).sum()))


def build_lod2(buildings, mats):
    """Roofer LoD2.2 meshes: walls with facade shader (UVs in meters), roofs textured from the LiDAR ortho."""
    rng = random.Random(11)
    for b in buildings:
        verts, faces = np.array(b["v"]), np.array(b["f"])
        mesh = mesh_from_arrays(f"bld_{b['id']}", verts, faces, uvs=np.array(b["uv"]), mat_idx=np.array(b["m"]))
        tower = b["height"] >= v1.TOWER_MIN_H
        color = rng.choice(v1.TOWER_PALETTE if tower else v1.LOWRISE_PALETTE)
        v1.add_object(f"bld_{b['id']}", mesh, [mats["tower" if tower else "lowrise"], mats["roof"], mats["roof"]],
                      {"wall_color": color})
    log.info("LoD2.2 buildings: %d", len(buildings))


def build_slabs(slabs, mat):
    """Balcony/slab bands from real tower cross-sections (0.45 m outward, 0.22 m thick)."""
    for i, s in enumerate(slabs):
        poly = orient(Polygon(s["ring"]).buffer(0), 1.0)
        if poly.is_empty or poly.geom_type != "Polygon":
            continue
        v1.add_object(f"slab_{i}", v1.prism_mesh("slab", poly, s["z"], s["z"] + 0.22, with_bottom=True), [mat, mat])


def main():
    mode = sys.argv[-1] if sys.argv[-1] in ("preview", "final") else "preview"
    res, samples = ((640, 360), 16) if mode == "preview" else ((1600, 900), 64)
    scene = json.load(open(os.path.join(SCENE_DIR, "scene.json")))
    street_meta = json.load(open(os.path.join(SCENE_DIR, "street.json")))
    street = dict(np.load(os.path.join(SCENE_DIR, "street.npz")))
    lod = json.load(open(LOD_JSON))
    size = scene["size"]
    v1.reset_scene()

    mats = {"tower": v1.facade_material("facade_tower", v1.FACADE_PARAMS["tower"]),
            "lowrise": v1.facade_material("facade_lowrise", v1.FACADE_PARAMS["lowrise"]),
            "roof": ortho_material("roof_ortho", size, 0.8),
            "slab": v1.simple_material("slab", (0.80, 0.80, 0.78), roughness=0.7)}
    build_lod2(lod["buildings"], mats)
    build_slabs(street_meta["slabs"], mats["slab"])
    build_ground(street, size)
    v1.build_trees(scene["trees"])
    v1.setup_world()

    tc = max(street_meta["towers"], key=lambda t: t["height"])
    cams = {"aerial": v1.add_camera("aerial", (-170, -190, 150), (10, 5, 20), 35),
            "drone": v1.add_camera("drone", (tc["cx"] - 80, tc["cy"] - 95, 38), (tc["cx"], tc["cy"], 42), 28)}
    for c in street_meta["cameras"]:
        tgt = (c["target"][0], c["target"][1], c["loc"][2] + 9.0)  # look along the street, slightly up
        cams[c["name"]] = v1.add_camera(c["name"], tuple(c["loc"]), tgt, 20)
    bpy.ops.wm.save_as_mainfile(filepath="/home/claude/blender/buceo_prototype_v2.blend")
    for name, cam in cams.items():
        v1.render(cam, os.path.join(OUT_DIR, f"v2_{mode}_{name}.png"), res, samples)


if __name__ == "__main__":
    main()
