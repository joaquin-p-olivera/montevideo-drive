"""Build and render the Buceo prototype in Blender (bpy) from LiDAR-derived scene data.

Real (from LiDAR): footprints, heights, terrain, roof colors, tree positions/heights/crown sizes, ground ortho.
Approximated (parametric): facade colors, floor height, window grid, balcony slabs, tree shapes.

Usage: bvenv/bin/python blender/build_scene.py [preview|final]
"""
import json
import logging
import math
import os
import random
import sys
import time

import bpy
import numpy as np
from mathutils import Vector
from shapely.geometry import Point, Polygon
from shapely.geometry.polygon import orient

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("blender")

SCENE_DIR = "/home/claude/blender/scene"
OUT_DIR = "/home/claude/blender/renders"
TOWER_MIN_H = 25.0
LOWRISE_PALETTE = [(0.62, 0.57, 0.48), (0.72, 0.70, 0.65), (0.55, 0.47, 0.38), (0.66, 0.60, 0.48),
                   (0.48, 0.47, 0.45), (0.60, 0.42, 0.32), (0.78, 0.76, 0.72)]
TOWER_PALETTE = [(0.80, 0.80, 0.79), (0.70, 0.71, 0.72), (0.76, 0.75, 0.72)]
FACADE_PARAMS = {  # meters: floor height, window spacing, window width, window band (fraction of floor)
    "tower": {"floor": 2.9, "spacing": 1.6, "width": 1.25, "v0": 0.12, "v1": 0.93},
    "lowrise": {"floor": 3.0, "spacing": 2.6, "width": 1.2, "v0": 0.32, "v1": 0.80},
}


def reset_scene():
    """Start from an empty scene."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def node(tree, kind, loc=(0, 0), **props):
    """Create a shader node and set its properties."""
    n = tree.nodes.new(kind)
    n.location = loc
    for k, v in props.items():
        setattr(n, k, v)
    return n


def math_node(tree, op, a, b=None, loc=(0, 0)):
    """Math node fed by sockets or constants."""
    n = node(tree, "ShaderNodeMath", loc, operation=op)
    for i, src in enumerate((a, b)):
        if src is None:
            continue
        if isinstance(src, (int, float)):
            n.inputs[i].default_value = src
        else:
            tree.links.new(src, n.inputs[i])
    return n.outputs[0]


def facade_material(name, p):
    """Procedural facade: wall color from object attribute, window grid from wall UVs in meters."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    t = mat.node_tree
    t.nodes.clear()
    out = node(t, "ShaderNodeOutputMaterial", (1400, 0))
    uv = node(t, "ShaderNodeUVMap", (-1200, 0))
    sep = node(t, "ShaderNodeSeparateXYZ", (-1000, 0))
    t.links.new(uv.outputs[0], sep.inputs[0])
    u_cells = math_node(t, "DIVIDE", sep.outputs[0], p["spacing"])
    v_cells = math_node(t, "DIVIDE", sep.outputs[1], p["floor"])
    fu, fv = math_node(t, "FRACT", u_cells), math_node(t, "FRACT", v_cells)
    a = (1 - p["width"] / p["spacing"]) / 2
    in_u = math_node(t, "MULTIPLY", math_node(t, "GREATER_THAN", fu, a), math_node(t, "LESS_THAN", fu, 1 - a))
    in_v = math_node(t, "MULTIPLY", math_node(t, "GREATER_THAN", fv, p["v0"]), math_node(t, "LESS_THAN", fv, p["v1"]))
    mask = math_node(t, "MULTIPLY", in_u, in_v)

    cell = node(t, "ShaderNodeCombineXYZ", (-200, -300))
    t.links.new(math_node(t, "FLOOR", u_cells), cell.inputs[0])
    t.links.new(math_node(t, "FLOOR", v_cells), cell.inputs[1])
    rnd = node(t, "ShaderNodeTexWhiteNoise", (0, -300), noise_dimensions="3D")
    t.links.new(cell.outputs[0], rnd.inputs[0])

    attr = node(t, "ShaderNodeAttribute", (-200, 300), attribute_type="OBJECT", attribute_name="wall_color")
    grime = node(t, "ShaderNodeTexNoise", (-200, 500))
    grime.inputs["Scale"].default_value = 0.6
    wall_col = node(t, "ShaderNodeMix", (100, 300), data_type="RGBA", blend_type="MULTIPLY")
    wall_col.inputs["Factor"].default_value = 0.18
    t.links.new(attr.outputs["Color"], wall_col.inputs["A"])
    t.links.new(grime.outputs["Color"], wall_col.inputs["B"])
    wall = node(t, "ShaderNodeBsdfPrincipled", (400, 300))
    t.links.new(wall_col.outputs["Result"], wall.inputs["Base Color"])
    wall.inputs["Roughness"].default_value = 0.85

    glass_ramp = node(t, "ShaderNodeValToRGB", (200, -300))
    glass_ramp.color_ramp.elements[0].color = (0.04, 0.06, 0.08, 1)
    glass_ramp.color_ramp.elements[1].color = (0.30, 0.36, 0.42, 1)
    t.links.new(rnd.outputs["Value"], glass_ramp.inputs[0])
    glass = node(t, "ShaderNodeBsdfPrincipled", (500, -300))
    t.links.new(glass_ramp.outputs[0], glass.inputs["Base Color"])
    glass.inputs["Roughness"].default_value = 0.06
    glass.inputs["Metallic"].default_value = 0.6

    mix = node(t, "ShaderNodeMixShader", (1100, 0))
    t.links.new(mask, mix.inputs[0])
    t.links.new(wall.outputs[0], mix.inputs[1])
    t.links.new(glass.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], out.inputs[0])
    return mat


def simple_material(name, color, roughness=0.9, attr=None):
    """Principled material, optionally colored by an object attribute."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    if attr:
        a = mat.node_tree.nodes.new("ShaderNodeAttribute")
        a.attribute_type, a.attribute_name = "OBJECT", attr
        mat.node_tree.links.new(a.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def prism_mesh(name, poly, z0, z1, with_bottom=False):
    """Extrude a shapely polygon into walls (UVs in meters along the perimeter) plus a roof n-gon."""
    verts, faces, uvs, mat_idx = [], [], [], []
    for ring in [poly.exterior, *poly.interiors]:
        pts = list(ring.coords)[:-1]
        u = 0.0
        for i, a in enumerate(pts):
            b = pts[(i + 1) % len(pts)]
            length = math.dist(a, b)
            k = len(verts)
            verts += [(a[0], a[1], z0), (b[0], b[1], z0), (b[0], b[1], z1), (a[0], a[1], z1)]
            faces.append((k, k + 1, k + 2, k + 3))
            uvs.append([(u, 0), (u + length, 0), (u + length, z1 - z0), (u, z1 - z0)])
            mat_idx.append(0)
            u += length
    ext = list(poly.exterior.coords)[:-1]
    k = len(verts)
    verts += [(x, y, z1) for x, y in ext]
    faces.append(tuple(range(k, k + len(ext))))
    uvs.append([(x, y) for x, y in ext])
    mat_idx.append(1)
    if with_bottom:
        k = len(verts)
        verts += [(x, y, z0) for x, y in ext]
        faces.append(tuple(reversed(range(k, k + len(ext)))))
        uvs.append([(x, y) for x, y in reversed(ext)])
        mat_idx.append(1)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new(name="UVMap")
    li = 0
    for f, fuv in zip(mesh.polygons, uvs):
        f.material_index = mat_idx[f.index]
        for j in range(f.loop_total):
            layer.data[li].uv = fuv[j]
            li += 1
    mesh.validate()
    return mesh


def add_object(name, mesh, mats, props=None):
    """Link a mesh object to the scene with materials and custom attributes."""
    obj = bpy.data.objects.new(name, mesh)
    for m in mats:
        obj.data.materials.append(m)
    for k, v in (props or {}).items():
        obj[k] = v
    bpy.context.scene.collection.objects.link(obj)
    return obj


def build_buildings(blocks, mats):
    """One object per LoD1.5 block; towers get per-floor slab bands as approximate balconies."""
    rng = random.Random(7)
    footprints, n_slabs = [], 0
    for i, b in enumerate(blocks):
        poly = Polygon(b["poly"][0], b["poly"][1:]).buffer(0)
        if poly.is_empty or poly.geom_type != "Polygon":
            continue
        poly = orient(poly, 1.0)
        height = b["top"] - b["base"]
        is_tower = height >= TOWER_MIN_H
        color = rng.choice(TOWER_PALETTE if is_tower else LOWRISE_PALETTE)
        roof = [c / 255 for c in b["roof_rgb"]]
        mesh = prism_mesh(f"block_{i}", poly, b["base"], b["top"])
        add_object(f"block_{i}", mesh, [mats["tower" if is_tower else "lowrise"], mats["roof"]],
                   {"wall_color": color, "roof_color": roof})
        footprints.append(poly)
        if is_tower and poly.area > 60:
            floor = FACADE_PARAMS["tower"]["floor"]
            slab_poly = orient(poly.buffer(0.45, join_style=2), 1.0)
            z = b["base"] + 2 * floor
            while z < b["top"] - floor:
                add_object(f"slab_{i}_{n_slabs}", prism_mesh("slab", slab_poly, z, z + 0.22, with_bottom=True),
                           [mats["slab"], mats["slab"]])
                z += floor
                n_slabs += 1
    log.info("Buildings: %d blocks, %d slab bands", len(footprints), n_slabs)
    return footprints


def build_ground(size, dtm, cell):
    """Terrain mesh from the DTM, textured with the LiDAR-derived ortho, plus a neutral surround."""
    ny, nx = dtm.shape
    xs = -size / 2 + (np.arange(nx) + 0.5) * cell
    ys = size / 2 - (np.arange(ny) + 0.5) * cell
    gx, gy = np.meshgrid(xs, ys)
    verts = np.column_stack([gx.ravel(), gy.ravel(), dtm.ravel() - 0.05])
    ii = np.arange(nx * ny).reshape(ny, nx)
    faces = np.column_stack([ii[:-1, :-1].ravel(), ii[1:, :-1].ravel(), ii[1:, 1:].ravel(), ii[:-1, 1:].ravel()])
    mesh = bpy.data.meshes.new("terrain")
    mesh.from_pydata(verts.tolist(), [], faces.tolist())
    uv = mesh.uv_layers.new(name="UVMap")
    loop_v = np.zeros(len(mesh.loops), np.int64)
    mesh.loops.foreach_get("vertex_index", loop_v)
    uvs = np.column_stack([(verts[loop_v, 0] + size / 2) / size, (verts[loop_v, 1] + size / 2) / size])
    uv.data.foreach_set("uv", uvs.ravel())
    mat = bpy.data.materials.new("ortho")
    mat.use_nodes = True
    t = mat.node_tree
    img = t.nodes.new("ShaderNodeTexImage")
    img.image = bpy.data.images.load(os.path.join(SCENE_DIR, "ortho.png"))
    bsdf = t.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.92
    t.links.new(img.outputs["Color"], bsdf.inputs["Base Color"])
    add_object("terrain", mesh, [mat])

    surround = bpy.data.meshes.new("surround")
    s = 1500
    surround.from_pydata([(-s, -s, float(dtm.min()) - 0.4), (s, -s, float(dtm.min()) - 0.4),
                          (s, s, float(dtm.min()) - 0.4), (-s, s, float(dtm.min()) - 0.4)], [], [(0, 1, 2, 3)])
    add_object("surround", surround, [simple_material("surround", (0.10, 0.11, 0.09))])


def build_trees(trees):
    """Trunk + displaced crown per LiDAR tree top (shape is approximate, size and position are measured)."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1.0)
    crown_src = bpy.context.active_object
    tex = bpy.data.textures.new("leafy", type="CLOUDS")
    tex.noise_scale = 0.35
    disp = crown_src.modifiers.new("disp", "DISPLACE")
    disp.texture, disp.strength = tex, 0.35
    bpy.ops.object.modifier_apply(modifier="disp")
    bpy.ops.object.shade_smooth()
    crown_mesh = crown_src.data
    bpy.data.objects.remove(crown_src)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=1.0, depth=1.0)
    trunk_src = bpy.context.active_object
    trunk_mesh = trunk_src.data
    bpy.data.objects.remove(trunk_src)

    leaf = bpy.data.materials.new("leaves")
    leaf.use_nodes = True
    t = leaf.node_tree
    info = t.nodes.new("ShaderNodeObjectInfo")
    ramp = t.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.07, 0.16, 0.05, 1)
    ramp.color_ramp.elements[1].color = (0.20, 0.30, 0.09, 1)
    t.links.new(info.outputs["Random"], ramp.inputs[0])
    t.links.new(ramp.outputs[0], t.nodes["Principled BSDF"].inputs["Base Color"])
    t.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.8
    bark = simple_material("bark", (0.18, 0.13, 0.09))

    for i, tr in enumerate(trees):
        r, h = tr["radius"], tr["height"]
        crown_h = min(max(2 * r * 0.85, h * 0.45), h * 0.8)
        crown = add_object(f"crown_{i}", crown_mesh, [leaf])
        crown.location = (tr["x"], tr["y"], tr["ground"] + h - crown_h / 2)
        crown.scale = (r, r, crown_h / 2)
        crown.rotation_euler[2] = (i * 1.7) % 6.28
        trunk = add_object(f"trunk_{i}", trunk_mesh, [bark])
        trunk_h = h - crown_h * 0.6
        trunk.location = (tr["x"], tr["y"], tr["ground"] + trunk_h / 2)
        trunk.scale = (0.12 + 0.02 * h ** 0.5, 0.12 + 0.02 * h ** 0.5, trunk_h)
    log.info("Trees: %d", len(trees))


def setup_world():
    """Physical sky and an afternoon sun from the north-west (southern hemisphere)."""
    world = bpy.data.worlds.new("sky")
    bpy.context.scene.world = world
    world.use_nodes = True
    t = world.node_tree
    sky = t.nodes.new("ShaderNodeTexSky")
    for st in ("MULTIPLE_SCATTERING", "NISHITA", "HOSEK_WILKIE"):
        try:
            sky.sky_type = st
            break
        except TypeError:
            continue
    try:
        sky.sun_elevation, sky.sun_rotation = math.radians(38), math.radians(135)
    except AttributeError:
        pass
    bg = t.nodes["Background"]
    bg.inputs["Strength"].default_value = 0.15
    t.links.new(sky.outputs["Color"], bg.inputs["Color"])
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy, sun.angle = 2.6, math.radians(1.5)
    sun_obj = bpy.data.objects.new("sun", sun)
    sun_obj.rotation_euler = (math.radians(52), 0, math.radians(135))
    bpy.context.scene.collection.objects.link(sun_obj)
    log.info("World: sky type %s", sky.sky_type)


def add_camera(name, loc, target, lens):
    """Camera looking at a target point."""
    cam = bpy.data.cameras.new(name)
    cam.lens, cam.clip_end = lens, 4000
    obj = bpy.data.objects.new(name, cam)
    obj.location = loc
    obj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(obj)
    return obj


def street_spot(footprints, blocks, trees, dtm, size, cell):
    """Find an open street point SE of the tower row (no building within 6 m), using measured footprints."""
    towers = [Polygon(b["poly"][0]).centroid for b in blocks if b["top"] - b["base"] >= TOWER_MIN_H]
    cx, cy = np.mean([p.x for p in towers]), np.mean([p.y for p in towers])
    xs = np.array([p.x for p in towers]); ys = np.array([p.y for p in towers])
    d = np.polyfit(xs, ys, 1) if np.ptp(xs) > 1 else [0, 0]
    along = np.array([1.0, d[0]]); along /= np.linalg.norm(along)
    perp = np.array([along[1], -along[0]])
    trunks = [Point(t["x"], t["y"]) for t in trees]
    best, best_score = None, -1.0
    for side in (1, -1):
        for dist in range(18, 80, 2):
            for shift in range(-50, 51, 5):
                p = np.array([cx, cy]) + side * perp * dist + along * shift
                if abs(p[0]) > size / 2 - 5 or abs(p[1]) > size / 2 - 5:
                    continue
                pt = Point(*p)
                if any(tp.distance(pt) < 4 for tp in trunks):
                    continue
                score = min(fp.distance(pt) for fp in footprints)  # most open point = widest street
                if score > best_score:
                    best, best_score = p, score
    if best is not None:
        r = int((size / 2 - best[1]) / cell); c = int((best[0] + size / 2) / cell)
        ground = float(dtm[np.clip(r, 0, dtm.shape[0] - 1), np.clip(c, 0, dtm.shape[1] - 1)])
        log.info("Street spot at %.1f,%.1f, clearance %.1f m", best[0], best[1], best_score)
        return (float(best[0]), float(best[1]), ground + 1.7), (cx, cy)
    return (cx + 40, cy - 60, 1.7), (cx, cy)


def render(cam, path, res, samples):
    """Cycles CPU render with denoising."""
    s = bpy.context.scene
    s.camera = cam
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.render.resolution_x, s.render.resolution_y = res
    s.render.filepath = path
    s.view_settings.view_transform = "AgX"
    s.view_settings.exposure = -1.3
    try:
        s.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    t = time.time()
    bpy.ops.render.render(write_still=True)
    log.info("Rendered %s in %.0fs", path, time.time() - t)


def main():
    mode = sys.argv[-1] if sys.argv[-1] in ("preview", "final") else "preview"
    res, samples = ((640, 360), 16) if mode == "preview" else ((1600, 900), 64)
    os.makedirs(OUT_DIR, exist_ok=True)
    data = json.load(open(os.path.join(SCENE_DIR, "scene.json")))
    dtm = np.load(os.path.join(SCENE_DIR, "dtm.npy"))
    reset_scene()

    mats = {"tower": facade_material("facade_tower", FACADE_PARAMS["tower"]),
            "lowrise": facade_material("facade_lowrise", FACADE_PARAMS["lowrise"]),
            "roof": simple_material("roof", (0.5, 0.5, 0.5), attr="roof_color"),
            "slab": simple_material("slab", (0.92, 0.92, 0.90), roughness=0.7)}
    footprints = build_buildings(data["blocks"], mats)
    build_ground(data["size"], dtm, data["dtm_cell"])
    build_trees(data["trees"])
    setup_world()

    spot, towers_c = street_spot(footprints, data["blocks"], data["trees"], dtm, data["size"], data["dtm_cell"])
    cams = {"aerial": add_camera("aerial", (-170, -190, 150), (10, 5, 20), 35),
            "drone": add_camera("drone", (towers_c[0] - 80, towers_c[1] - 95, 38), (towers_c[0], towers_c[1], 42), 28),
            "street": add_camera("street", spot, (towers_c[0], towers_c[1], 16), 20)}
    bpy.ops.wm.save_as_mainfile(filepath="/home/claude/blender/buceo_prototype.blend")
    for name, cam in cams.items():
        render(cam, os.path.join(OUT_DIR, f"{mode}_{name}.png"), res, samples)


if __name__ == "__main__":
    main()
