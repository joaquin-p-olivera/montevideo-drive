"""Buceo demo (More Buceo -> Playa del Buceo) in Blender, from gis/demo/out.

Real data: LoD2.2 buildings (Roofer), terrain + sea, roof/lot textures (LiDAR RGB), sidewalks/curbs/roads
(Intendencia), street trees with species and height, street lamps, containers, bus stops, LiDAR-only trees.
Approximated: facade windows/colors/storefronts, materials, object shapes (trees, lamps, shelters).

Usage: bvenv/bin/python blender/build_demo.py [preview|final] [camera names...]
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
import build_scene as v1  # noqa: E402
import build_scene_v2 as v2  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("demo")

D = "/home/claude/gis/demo/out"
OUT_DIR = "/home/claude/blender/renders/demo"
TOWER_MIN_H = 25.0
SPECIES = {  # crown shape (horizontal radius factor, vertical squash), leaf color range
    "Fresno americano": (0.38, 0.85, ((0.10, 0.20, 0.05), (0.22, 0.32, 0.09))),
    "Fresno europeo": (0.38, 0.85, ((0.10, 0.20, 0.05), (0.22, 0.32, 0.09))),
    "Paraiso": (0.42, 0.75, ((0.18, 0.26, 0.06), (0.32, 0.38, 0.10))),
    "Parasol de la China": (0.45, 0.45, ((0.08, 0.18, 0.05), (0.18, 0.28, 0.08))),
    "Tipa": (0.55, 0.55, ((0.12, 0.22, 0.05), (0.24, 0.33, 0.08))),
    "Jacaranda": (0.45, 0.65, ((0.28, 0.20, 0.45), (0.40, 0.30, 0.62))),
    "Laurel rosa": (0.45, 0.9, ((0.30, 0.18, 0.22), (0.45, 0.28, 0.32))),
    "Platano": (0.45, 0.8, ((0.14, 0.24, 0.06), (0.26, 0.34, 0.10))),
}
DEFAULT_SPECIES = (0.40, 0.8, ((0.09, 0.19, 0.05), (0.21, 0.31, 0.09)))


def facade_material_v3(name, tower):
    """Facade with per-object window params (attribute 'facade' = spacing, width ratio, floor height)
    and a ground-floor storefront band (taller, wider glass) on the first 3.6 m."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    t = mat.node_tree
    t.nodes.clear()
    M = lambda op, a, b=None: v1.math_node(t, op, a, b)  # noqa: E731
    out = t.nodes.new("ShaderNodeOutputMaterial")
    uv = t.nodes.new("ShaderNodeUVMap")
    sep = t.nodes.new("ShaderNodeSeparateXYZ")
    t.links.new(uv.outputs[0], sep.inputs[0])
    fac = t.nodes.new("ShaderNodeAttribute"); fac.attribute_type, fac.attribute_name = "OBJECT", "facade"
    fsep = t.nodes.new("ShaderNodeSeparateXYZ")
    t.links.new(fac.outputs["Vector"], fsep.inputs[0])
    spacing, wratio, floor_h = fsep.outputs[0], fsep.outputs[1], fsep.outputs[2]
    u, v = sep.outputs[0], sep.outputs[1]
    gf = 3.6
    upper_v = M("SUBTRACT", v, gf)
    is_ground = M("LESS_THAN", v, gf)
    # upper floors
    uc, vc = M("DIVIDE", u, spacing), M("DIVIDE", upper_v, floor_h)
    fu, fv = M("FRACT", uc), M("FRACT", vc)
    a = M("MULTIPLY", M("SUBTRACT", 1.0, wratio), 0.5)
    in_u = M("MULTIPLY", M("GREATER_THAN", fu, a), M("LESS_THAN", fu, M("SUBTRACT", 1.0, a)))
    in_v = M("MULTIPLY", M("GREATER_THAN", fv, 0.12 if tower else 0.30), M("LESS_THAN", fv, 0.92 if tower else 0.80))
    upper_mask = M("MULTIPLY", in_u, in_v)
    # ground floor storefronts: 4.5 m bays, 3.9 m glass, from 0.35 to 3.0 m
    gu = M("FRACT", M("DIVIDE", u, 4.5))
    g_in_u = M("MULTIPLY", M("GREATER_THAN", gu, 0.07), M("LESS_THAN", gu, 0.93))
    g_in_v = M("MULTIPLY", M("GREATER_THAN", v, 0.35), M("LESS_THAN", v, 3.0))
    ground_mask = M("MULTIPLY", g_in_u, g_in_v)
    mask = M("ADD", M("MULTIPLY", is_ground, ground_mask), M("MULTIPLY", M("SUBTRACT", 1.0, is_ground), upper_mask))
    # per-window random tint
    cell = t.nodes.new("ShaderNodeCombineXYZ")
    t.links.new(M("FLOOR", uc), cell.inputs[0]); t.links.new(M("FLOOR", vc), cell.inputs[1])
    info = t.nodes.new("ShaderNodeObjectInfo")
    t.links.new(info.outputs["Random"], cell.inputs[2])
    rnd = t.nodes.new("ShaderNodeTexWhiteNoise"); rnd.noise_dimensions = "3D"
    t.links.new(cell.outputs[0], rnd.inputs[0])
    gramp = t.nodes.new("ShaderNodeValToRGB")
    gramp.color_ramp.elements[0].color = (0.03, 0.045, 0.06, 1)
    gramp.color_ramp.elements[1].color = (0.26, 0.31, 0.36, 1)
    t.links.new(rnd.outputs["Value"], gramp.inputs[0])
    glass = t.nodes.new("ShaderNodeBsdfPrincipled")
    t.links.new(gramp.outputs[0], glass.inputs["Base Color"])
    glass.inputs["Roughness"].default_value = 0.05
    glass.inputs["Metallic"].default_value = 0.55
    # wall: object color with grime, darker plinth on ground floor
    col = t.nodes.new("ShaderNodeAttribute"); col.attribute_type, col.attribute_name = "OBJECT", "wall_color"
    grime = t.nodes.new("ShaderNodeTexNoise"); grime.inputs["Scale"].default_value = 0.7
    mix = t.nodes.new("ShaderNodeMix"); mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.2
    t.links.new(col.outputs["Color"], mix.inputs["A"]); t.links.new(grime.outputs["Color"], mix.inputs["B"])
    plinth = t.nodes.new("ShaderNodeMix"); plinth.data_type = "RGBA"
    t.links.new(is_ground, plinth.inputs["Factor"])
    t.links.new(mix.outputs["Result"], plinth.inputs["A"])
    plinth.inputs["B"].default_value = (0.32, 0.31, 0.30, 1)
    wall = t.nodes.new("ShaderNodeBsdfPrincipled")
    t.links.new(plinth.outputs["Result"], wall.inputs["Base Color"])
    wall.inputs["Roughness"].default_value = 0.85
    sh = t.nodes.new("ShaderNodeMixShader")
    t.links.new(mask, sh.inputs[0]); t.links.new(wall.outputs[0], sh.inputs[1]); t.links.new(glass.outputs[0], sh.inputs[2])
    t.links.new(sh.outputs[0], out.inputs[0])
    return mat


def ortho_material(name, size_xy, roughness=0.88):
    """Ortho image sampled by world XY over the rectangular demo area."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    t = mat.node_tree
    bsdf = t.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = roughness
    geo = t.nodes.new("ShaderNodeNewGeometry")
    add = t.nodes.new("ShaderNodeVectorMath"); add.operation = "ADD"; add.inputs[1].default_value = (size_xy[0] / 2, size_xy[1] / 2, 0)
    div = t.nodes.new("ShaderNodeVectorMath"); div.operation = "DIVIDE"; div.inputs[1].default_value = (size_xy[0], size_xy[1], 1)
    img = t.nodes.new("ShaderNodeTexImage")
    img.image = bpy.data.images.get("ortho.png") or bpy.data.images.load(f"{D}/ortho.png")
    img.extension = "EXTEND"
    t.links.new(geo.outputs["Position"], add.inputs[0]); t.links.new(add.outputs[0], div.inputs[0])
    t.links.new(div.outputs[0], img.inputs[0]); t.links.new(img.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def water_material():
    mat = bpy.data.materials.new("sea")
    mat.use_nodes = True
    t = mat.node_tree
    bsdf = t.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.05, 0.09, 0.08, 1)
    bsdf.inputs["Roughness"].default_value = 0.06
    noise = t.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 0.4; noise.inputs["Detail"].default_value = 6
    bump = t.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.25
    t.links.new(noise.outputs["Fac"], bump.inputs["Height"]); t.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def build_terrain(scene):
    """0.5 m heightfield over the whole area (lots, beach, parks) textured with the ortho; sea cells sunk."""
    dtm = np.load(f"{D}/dtm.npy")
    ny, nx = dtm.shape
    sx, sy = scene["size"]
    cell = scene["cell"]
    xs = -sx / 2 + (np.arange(nx) + 0.5) * cell
    ys = sy / 2 - (np.arange(ny) + 0.5) * cell
    gx, gy = np.meshgrid(xs, ys)
    paved = np.load(f"{D}/paved.npy")
    dtm = np.where(paved, dtm - 0.35, dtm)  # keep terrain below draped roads/sidewalks
    verts = np.column_stack([gx.ravel(), gy.ravel(), dtm.ravel() - 0.04])
    ii = np.arange(nx * ny).reshape(ny, nx)
    faces = np.column_stack([ii[:-1, :-1].ravel(), ii[1:, :-1].ravel(), ii[1:, 1:].ravel(), ii[:-1, 1:].ravel()])
    mesh = v2.mesh_from_arrays("terrain", verts, faces)
    v1.add_object("terrain", mesh, [ortho_material("lots", (sx, sy))])
    land = bpy.data.meshes.new("surround")
    s = 3000
    land.from_pydata([(-s, -s, -0.6), (s, -s, -0.6), (s, s, -0.6), (-s, s, -0.6)], [], [(0, 1, 2, 3)])
    v1.add_object("surround", land, [v1.simple_material("surround", (0.07, 0.085, 0.06))])
    sea = bpy.data.meshes.new("sea")
    sea.from_pydata([(-60, -3000, -0.05), (3000, -3000, -0.05), (3000, -120, -0.05), (-60, -120, -0.05)], [], [(0, 1, 2, 3)])
    v1.add_object("sea", sea, [water_material()])
    log.info("Terrain %dx%d", nx, ny)


def build_street():
    """Draped road + raised sidewalks + curb walls from the municipal layers."""
    s = np.load(f"{D}/street_meshes.npz")
    road = v2.mesh_from_arrays("road", s["road_v"], s["road_t"], uvs=s["road_v"][:, :2])
    v1.add_object("road", road, [v2.asphalt_material()])
    walk = v2.mesh_from_arrays("sidewalk", s["sidewalk_v"], s["sidewalk_t"], uvs=s["sidewalk_v"][:, :2])
    v1.add_object("sidewalk", walk, [v2.sidewalk_material()])
    curb = v2.mesh_from_arrays("curb", s["curb_v"], s["curb_t"])
    v1.add_object("curb", curb, [v1.simple_material("curb", (0.55, 0.54, 0.52), 0.8)])


def build_buildings():
    lod = json.load(open(f"{D}/buildings_lod22.json"))
    size = json.load(open(f"{D}/scene.json"))["size"]
    roof = ortho_material("roofs", size, 0.8)
    mats = {True: facade_material_v3("facade_tower", True), False: facade_material_v3("facade_low", False)}
    rng = random.Random(5)
    for b in lod["buildings"]:
        tower = b["height"] >= TOWER_MIN_H
        mesh = v2.mesh_from_arrays(f"b{b['id']}", np.array(b["v"]), np.array(b["f"]), uvs=np.array(b["uv"]), mat_idx=np.array(b["m"]))
        color = rng.choice(v1.TOWER_PALETTE if tower else v1.LOWRISE_PALETTE)
        facade = (rng.uniform(1.4, 1.8), rng.uniform(0.72, 0.82), 2.85) if tower else (rng.uniform(2.2, 3.4), rng.uniform(0.38, 0.55), rng.uniform(2.9, 3.3))
        v1.add_object(f"b{b['id']}", mesh, [mats[tower], roof, roof], {"wall_color": color, "facade": facade})
    log.info("Buildings: %d", len(lod["buildings"]))


def proto_mesh(kind):
    """Base meshes for instanced objects (created once, linked many times)."""
    if kind == "crown":
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1.0)
        o = bpy.context.active_object
        tex = bpy.data.textures.new("leafy", type="CLOUDS"); tex.noise_scale = 0.3
        m = o.modifiers.new("d", "DISPLACE"); m.texture, m.strength = tex, 0.32
        bpy.ops.object.modifier_apply(modifier="d"); bpy.ops.object.shade_smooth()
    elif kind == "cyl":
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=1.0, depth=1.0)
        o = bpy.context.active_object
    else:
        bpy.ops.mesh.primitive_cube_add(size=1.0)
        o = bpy.context.active_object
    mesh = o.data
    bpy.data.objects.remove(o)
    return mesh


def place(name, mesh, mat, loc, scale, rot_z=0.0):
    """Linked-duplicate object with its own (object-linked) material, so shared meshes keep per-object colors."""
    if len(mesh.materials) == 0:
        mesh.materials.append(mat)
    o = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(o)
    o.material_slots[0].link = "OBJECT"
    o.material_slots[0].material = mat
    o.location, o.scale, o.rotation_euler[2] = loc, scale, rot_z
    return o


def leaf_material(name, c0, c1):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    t = mat.node_tree
    info = t.nodes.new("ShaderNodeObjectInfo")
    ramp = t.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*c0, 1); ramp.color_ramp.elements[1].color = (*c1, 1)
    t.links.new(info.outputs["Random"], ramp.inputs[0])
    t.links.new(ramp.outputs[0], t.nodes["Principled BSDF"].inputs["Base Color"])
    t.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.8
    return mat


def build_instances():
    items = json.load(open(f"{D}/instances.json"))
    crown, cyl, cube = proto_mesh("crown"), proto_mesh("cyl"), proto_mesh("cube")
    bark = v1.simple_material("bark", (0.16, 0.12, 0.08))
    metal = v1.simple_material("metal", (0.30, 0.31, 0.32), 0.45)
    lamp_head = v1.simple_material("lamp_head", (0.55, 0.56, 0.58), 0.35)
    bin_mat = v1.simple_material("container", (0.12, 0.16, 0.14), 0.6)
    glass = v1.simple_material("shelter_glass", (0.6, 0.65, 0.7), 0.05)
    leaf_mats = {}
    counts = {}
    for i, it in enumerate(items):
        x, y, z, kind = it["x"], it["y"], it["z"], it["type"]
        counts[kind] = counts.get(kind, 0) + 1
        if kind == "tree":
            sp = SPECIES.get(it["kind"], DEFAULT_SPECIES)
            if it["kind"] == "Ejemplar seco":
                place(f"t{i}", cyl, bark, (x, y, z + it["height"] / 2), (0.15, 0.15, it["height"]))
                continue
            h = max(it["height"], 3.0)
            r = it.get("radius") or float(np.clip(h * sp[0], 1.2, 5.5))
            ch = min(max(2 * r * sp[1], h * 0.4), h * 0.8)
            if it["kind"] not in leaf_mats:
                leaf_mats[it["kind"]] = leaf_material(f"leaf_{it['kind']}", *sp[2])
            place(f"c{i}", crown, leaf_mats[it["kind"]], (x, y, z + h - ch / 2), (r, r, ch / 2), i * 1.3)
            th = h - ch * 0.6
            place(f"k{i}", cyl, bark, (x, y, z + th / 2), (0.1 + 0.015 * h, 0.1 + 0.015 * h, th))
        elif kind == "lamp":
            hd = it["heading"]
            place(f"lp{i}", cyl, metal, (x, y, z + 4.5), (0.08, 0.08, 9.0))
            ax, ay = x + 0.9 * math.cos(hd), y + 0.9 * math.sin(hd)
            place(f"la{i}", cube, metal, (ax, ay, z + 8.9), (1.8, 0.08, 0.08), hd)
            place(f"lh{i}", cube, lamp_head, (x + 1.7 * math.cos(hd), y + 1.7 * math.sin(hd), z + 8.85), (0.6, 0.28, 0.12), hd)
        elif kind == "container":
            place(f"bin{i}", cube, bin_mat, (x, y, z + 0.15 + 0.7), (1.9, 1.15, 1.4), it["heading"] + math.pi / 2)
        elif kind == "bus_stop":
            hd = it["heading"]
            if it.get("shelter"):
                place(f"sr{i}", cube, metal, (x, y, z + 2.5), (3.2, 1.6, 0.08), hd + math.pi / 2)
                bx, by = x - 0.75 * math.cos(hd), y - 0.75 * math.sin(hd)
                place(f"sb{i}", cube, glass, (bx, by, z + 1.35), (3.0, 0.05, 2.1), hd + math.pi / 2)
            place(f"sp{i}", cyl, metal, (x + 0.6 * math.cos(hd), y + 0.6 * math.sin(hd), z + 1.4), (0.05, 0.05, 2.8))
    log.info("Instances placed: %s", counts)


def build_slabs(slabs):
    mat = v1.simple_material("slab", (0.80, 0.80, 0.78), 0.7)
    for i, s in enumerate(slabs):
        poly = orient(Polygon(s["ring"]).buffer(0), 1.0)
        if poly.is_empty or poly.geom_type != "Polygon":
            continue
        v1.add_object(f"slab_{i}", v1.prism_mesh("slab", poly, s["z"], s["z"] + 0.22, with_bottom=True), [mat, mat])


def cameras(extras):
    tall = max(extras["towers"], key=lambda t: t["height"])
    cams = {"hero": v1.add_camera("hero", (240, -430, 120), (-30, 110, 22), 30),
            "overview": v1.add_camera("overview", (-420, -600, 520), (0, 0, 0), 35),
            "tower": v1.add_camera("tower", (tall["cx"] - 85, tall["cy"] - 100, 40), (tall["cx"], tall["cy"], 42), 28)}
    for c in extras["cameras"]:
        tgt = (c["loc"][0] + 160, c["loc"][1] + 110, c["loc"][2] + 6) if c["name"] == "rambla" else (c["target"][0], c["target"][1], c["loc"][2] + 9.0)
        cams[c["name"]] = v1.add_camera(c["name"], tuple(c["loc"]), tuple(tgt), 22 if c["name"] != "rambla" else 26)
    return cams


def main():
    args = [a for a in sys.argv[1:] if not a.endswith(".py")]
    mode = "final" if "final" in args else "preview"
    only = [a for a in args if a not in ("final", "preview")]
    res, samples = ((640, 360), 16) if mode == "preview" else ((1600, 900), 48)
    os.makedirs(OUT_DIR, exist_ok=True)
    scene = json.load(open(f"{D}/scene.json"))
    extras = json.load(open(f"{D}/extras.json"))
    v1.reset_scene()
    build_terrain(scene)
    build_street()
    build_buildings()
    build_slabs(extras["slabs"])
    build_instances()
    v1.setup_world()
    cams = cameras(extras)
    bpy.ops.wm.save_as_mainfile(filepath="/home/claude/blender/buceo_demo.blend")
    for name, cam in cams.items():
        if only and name not in only:
            continue
        v1.render(cam, f"{OUT_DIR}/{mode}_{name}.png", res, samples)


if __name__ == "__main__":
    main()
