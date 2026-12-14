"""Buceo demo setup for Unreal Engine 5.8 (editor Python).

Builds the whole demo level from this package without manual editor work:
  1. imports the GLB meshes (buildings, terrain, streets + sea),
  2. creates materials (procedural facades with windows, asphalt, sidewalk tiles, curb, sea, props),
  3. spawns every mesh in a new level and assigns materials,
  4. calibrates axes against known buildings and places trees, street lamps, containers and bus stops from CSV,
  5. adds sun, sky, fog, a PlayerStart and saves everything.

Run it through run_setup.bat, or inside the editor: Tools > Execute Python Script...
Log file: <package>/setup_log.txt
"""
import csv
import json
import logging
import math
import os
import random
import re
import sys
import time

import unreal

PACKAGE_DIR = os.path.dirname(os.path.abspath(__file__))
GAME_ROOT = "/Game/Buceo"
MAP_PATH = f"{GAME_ROOT}/Maps/Buceo_Demo"
CM = 100.0  # Unreal units per meter
MESH_FILES = {  # file -> content subfolder
    "buildings_walls.glb": "Walls",
    "buildings_roofs.glb": "Roofs",
    "terrain.glb": "Terrain",
    "streets_and_sea.glb": "Streets",
}
LOW_WALL_COLORS = [(0.62, 0.57, 0.48), (0.72, 0.70, 0.65), (0.55, 0.47, 0.38), (0.66, 0.60, 0.48),
                   (0.48, 0.47, 0.45), (0.60, 0.42, 0.32), (0.78, 0.76, 0.72)]
TOWER_WALL_COLORS = [(0.80, 0.80, 0.79), (0.70, 0.71, 0.72), (0.76, 0.75, 0.72)]


# ---------------------------------------------------------------- logging

def setup_logging():
    """Log to setup_log.txt and to the Unreal output log."""
    logger = logging.getLogger("buceo")
    logger.setLevel(logging.INFO)
    logger.handlers.clear()
    fh = logging.FileHandler(os.path.join(PACKAGE_DIR, "setup_log.txt"), mode="w", encoding="utf-8")
    fh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    logger.addHandler(fh)

    class UnrealHandler(logging.Handler):
        def emit(self, record):
            msg = "[Buceo] " + self.format(record)
            (unreal.log_error if record.levelno >= logging.ERROR else unreal.log_warning if record.levelno >= logging.WARNING else unreal.log)(msg)

    logger.addHandler(UnrealHandler())
    return logger


log = setup_logging()


# ---------------------------------------------------------------- helpers: assets

def asset_tools():
    return unreal.AssetToolsHelpers.get_asset_tools()


def import_glb(file_name, sub_folder):
    """Import one GLB with the default Interchange pipeline; returns imported asset paths."""
    path = os.path.join(PACKAGE_DIR, "meshes", file_name)
    task = unreal.AssetImportTask()
    task.set_editor_property("filename", path)
    task.set_editor_property("destination_path", f"{GAME_ROOT}/{sub_folder}")
    task.set_editor_property("automated", True)
    task.set_editor_property("replace_existing", True)
    task.set_editor_property("save", True)
    t0 = time.time()
    asset_tools().import_asset_tasks([task])
    paths = list(task.get_editor_property("imported_object_paths") or [])
    if not paths:  # some Interchange versions do not fill imported_object_paths: list the folder instead
        paths = list(unreal.EditorAssetLibrary.list_assets(f"{GAME_ROOT}/{sub_folder}", recursive=True))
    log.info("Imported %s -> %d assets in %.0fs", file_name, len(paths), time.time() - t0)
    return paths


def static_meshes_in(paths):
    meshes = []
    for p in paths:
        asset = unreal.EditorAssetLibrary.load_asset(p.split(".")[0] if "." in p and p.count(".") > 1 else p)
        if isinstance(asset, unreal.StaticMesh):
            meshes.append(asset)
    return meshes


def create_or_load(name, folder, asset_class, factory):
    path = f"{folder}/{name}"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    return asset_tools().create_asset(name, folder, asset_class, factory)


# ---------------------------------------------------------------- helpers: materials

MEL = unreal.MaterialEditingLibrary


def expr(mat, cls, x, y):
    return MEL.create_material_expression(mat, cls, x, y)


def scalar_param(mat, name, value, x, y):
    e = expr(mat, unreal.MaterialExpressionScalarParameter, x, y)
    e.set_editor_property("parameter_name", name)
    e.set_editor_property("default_value", value)
    return e


def vector_param(mat, name, rgb, x, y):
    e = expr(mat, unreal.MaterialExpressionVectorParameter, x, y)
    e.set_editor_property("parameter_name", name)
    e.set_editor_property("default_value", unreal.LinearColor(rgb[0], rgb[1], rgb[2], 1.0))
    return e


def custom_node(mat, code, input_names, x, y):
    """HLSL Custom node returning a float; inputs connected later by name."""
    e = expr(mat, unreal.MaterialExpressionCustom, x, y)
    e.set_editor_property("code", code)
    e.set_editor_property("output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT1)
    inputs = []
    for n in input_names:
        ci = unreal.CustomInput()  # UE structs do not take keyword args in their constructor
        ci.set_editor_property("input_name", n)
        inputs.append(ci)
    e.set_editor_property("inputs", inputs)
    return e


def mask(mat, src, channel, x, y):
    e = expr(mat, unreal.MaterialExpressionComponentMask, x, y)
    for c in "rgba":
        e.set_editor_property(c, c == channel)
    MEL.connect_material_expressions(src, "", e, "")
    return e


def meters(mat, src_cm, x, y):
    """Divide a centimeter value by 100."""
    e = expr(mat, unreal.MaterialExpressionDivide, x, y)
    e.set_editor_property("const_b", CM)
    MEL.connect_material_expressions(src_cm, "", e, "A")
    return e


def lerp(mat, a, b, alpha, x, y):
    e = expr(mat, unreal.MaterialExpressionLinearInterpolate, x, y)
    MEL.connect_material_expressions(a, "", e, "A")
    MEL.connect_material_expressions(b, "", e, "B")
    MEL.connect_material_expressions(alpha, "", e, "Alpha")
    return e


def new_material(name, folder):
    mat = create_or_load(name, folder, unreal.Material, unreal.MaterialFactoryNew())
    MEL.delete_all_material_expressions(mat)
    return mat


def build_facade_material(folder):
    """Parent facade material: window grid from UV.u (meters along wall) and world Z (floors)."""
    mat = new_material("M_Facade", folder)
    uv = expr(mat, unreal.MaterialExpressionTextureCoordinate, -1400, 0)
    u = mask(mat, uv, "r", -1200, 0)
    wp = expr(mat, unreal.MaterialExpressionWorldPosition, -1400, 200)
    z = meters(mat, mask(mat, wp, "b", -1200, 200), -1000, 200)
    spacing = scalar_param(mat, "Spacing", 2.6, -1000, 400)
    width = scalar_param(mat, "WidthRatio", 0.45, -1000, 500)
    floor_h = scalar_param(mat, "FloorH", 3.0, -1000, 600)
    v0 = scalar_param(mat, "V0", 0.30, -1000, 700)
    v1 = scalar_param(mat, "V1", 0.80, -1000, 800)
    win = custom_node(mat, (
        "float fu = frac(U / Spacing); float fv = frac(Z / FloorH);"
        "float a = (1.0 - WidthRatio) * 0.5;"
        "return (fu > a && fu < 1.0 - a && fv > V0 && fv < V1) ? 1.0 : 0.0;"),
        ["U", "Z", "Spacing", "WidthRatio", "FloorH", "V0", "V1"], -700, 300)
    for src, name in ((u, "U"), (z, "Z"), (spacing, "Spacing"), (width, "WidthRatio"), (floor_h, "FloorH"), (v0, "V0"), (v1, "V1")):
        MEL.connect_material_expressions(src, "", win, name)
    rnd = custom_node(mat, "return frac(sin(dot(float2(floor(U / Spacing), floor(Z / FloorH)), float2(12.9898, 78.233))) * 43758.5453);",
                      ["U", "Z", "Spacing", "FloorH"], -700, 600)
    for src, name in ((u, "U"), (z, "Z"), (spacing, "Spacing"), (floor_h, "FloorH")):
        MEL.connect_material_expressions(src, "", rnd, name)
    wall = vector_param(mat, "WallColor", (0.7, 0.68, 0.62), -400, -200)
    glass_dark = vector_param(mat, "GlassDark", (0.03, 0.045, 0.06), -700, 800)
    glass_light = vector_param(mat, "GlassLight", (0.26, 0.31, 0.36), -700, 950)
    glass = lerp(mat, glass_dark, glass_light, rnd, -400, 700)
    base = lerp(mat, wall, glass, win, -100, 0)
    r_wall = scalar_param(mat, "WallRoughness", 0.85, -400, 200)
    r_glass = expr(mat, unreal.MaterialExpressionConstant, -400, 300); r_glass.set_editor_property("r", 0.05)
    rough = lerp(mat, r_wall, r_glass, win, -100, 200)
    zero = expr(mat, unreal.MaterialExpressionConstant, -400, 400); zero.set_editor_property("r", 0.0)
    metal_glass = expr(mat, unreal.MaterialExpressionConstant, -400, 500); metal_glass.set_editor_property("r", 0.6)
    metal = lerp(mat, zero, metal_glass, win, -100, 400)
    MEL.connect_material_property(base, "", unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.connect_material_property(metal, "", unreal.MaterialProperty.MP_METALLIC)
    MEL.recompile_material(mat)
    log.info("Material M_Facade built")
    return mat


def build_world_pattern_material(name, folder, code, color_a, color_b, roughness):
    """Material whose color mixes two params by an HLSL pattern of world XY in meters (tiles, asphalt grain)."""
    mat = new_material(name, folder)
    wp = expr(mat, unreal.MaterialExpressionWorldPosition, -1000, 0)
    x = meters(mat, mask(mat, wp, "r", -800, 0), -600, 0)
    y = meters(mat, mask(mat, wp, "g", -800, 150), -600, 150)
    pat = custom_node(mat, code, ["X", "Y"], -400, 0)
    MEL.connect_material_expressions(x, "", pat, "X")
    MEL.connect_material_expressions(y, "", pat, "Y")
    a = vector_param(mat, "ColorA", color_a, -400, 200)
    b = vector_param(mat, "ColorB", color_b, -400, 350)
    MEL.connect_material_property(lerp(mat, a, b, pat, -150, 0), "", unreal.MaterialProperty.MP_BASE_COLOR)
    r = scalar_param(mat, "Roughness", roughness, -150, 250)
    MEL.connect_material_property(r, "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.recompile_material(mat)
    return mat


def build_simple_material(name, folder):
    """Parent for flat colored things (props, curb, sea)."""
    mat = new_material(name, folder)
    c = vector_param(mat, "Color", (0.5, 0.5, 0.5), -400, 0)
    r = scalar_param(mat, "Roughness", 0.8, -400, 200)
    m = scalar_param(mat, "Metallic", 0.0, -400, 300)
    MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(r, "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.connect_material_property(m, "", unreal.MaterialProperty.MP_METALLIC)
    MEL.recompile_material(mat)
    return mat


def make_instance(name, folder, parent, vectors=None, scalars=None):
    mi = create_or_load(name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    MEL.set_material_instance_parent(mi, parent)
    for k, rgb in (vectors or {}).items():
        MEL.set_material_instance_vector_parameter_value(mi, k, unreal.LinearColor(rgb[0], rgb[1], rgb[2], 1.0))
    for k, v in (scalars or {}).items():
        MEL.set_material_instance_scalar_parameter_value(mi, k, v)
    MEL.update_material_instance(mi)
    return mi


def safe_build(builder, fallback, label):
    """Run a material builder; on any API error log it and return the fallback so the setup keeps going."""
    try:
        return builder()
    except Exception:
        log.exception("Material %s failed; using a flat-color fallback", label)
        return fallback


def build_materials(config):
    folder = f"{GAME_ROOT}/Materials"
    simple = build_simple_material("M_Simple", folder)
    facade = safe_build(lambda: build_facade_material(folder), simple, "M_Facade")
    rng = random.Random(7)
    mats = {"low": [], "tower": []}
    for i, c in enumerate(LOW_WALL_COLORS):
        mats["low"].append(make_instance(f"MI_Facade_Low_{i}", folder, facade, {"WallColor": c, "Color": c},
                                         {"Spacing": rng.uniform(2.2, 3.4), "WidthRatio": rng.uniform(0.38, 0.55), "FloorH": rng.uniform(2.9, 3.3)}))
    for i, c in enumerate(TOWER_WALL_COLORS):
        mats["tower"].append(make_instance(f"MI_Facade_Tower_{i}", folder, facade, {"WallColor": c, "Color": c},
                                           {"Spacing": rng.uniform(1.4, 1.8), "WidthRatio": rng.uniform(0.72, 0.82), "FloorH": 2.85, "V0": 0.12, "V1": 0.92}))
    mats["ground"] = make_instance("MI_Facade_Ground", folder, facade, {"WallColor": (0.32, 0.31, 0.30), "Color": (0.32, 0.31, 0.30)},
                                   {"Spacing": 4.5, "WidthRatio": 0.86, "FloorH": 3.6, "V0": -1.0, "V1": 2.0})
    mats["sidewalk"] = safe_build(lambda: build_world_pattern_material(
        "M_Sidewalk", folder, "float2 f = frac(float2(X, Y) / 0.4); return (f.x < 0.03 || f.y < 0.03) ? 0.0 : 1.0;",
        (0.25, 0.25, 0.24), (0.45, 0.44, 0.41), 0.8),
        make_instance("MI_Sidewalk_Flat", folder, simple, {"Color": (0.45, 0.44, 0.41)}), "M_Sidewalk")
    mats["road"] = safe_build(lambda: build_world_pattern_material(
        "M_Asphalt", folder, "return frac(sin(dot(floor(float2(X, Y) / 0.03), float2(12.9898, 78.233))) * 43758.5453);",
        (0.035, 0.035, 0.037), (0.085, 0.084, 0.082), 0.92),
        make_instance("MI_Asphalt_Flat", folder, simple, {"Color": (0.06, 0.06, 0.06)}, {"Roughness": 0.92}), "M_Asphalt")
    mats["curb"] = make_instance("MI_Curb", folder, simple, {"Color": (0.55, 0.54, 0.52)})
    mats["sea"] = make_instance("MI_Sea", folder, simple, {"Color": (0.05, 0.09, 0.08)}, {"Roughness": 0.05})
    mats["bark"] = make_instance("MI_Bark", folder, simple, {"Color": (0.16, 0.12, 0.08)})
    mats["metal"] = make_instance("MI_Metal", folder, simple, {"Color": (0.30, 0.31, 0.32)}, {"Roughness": 0.45, "Metallic": 0.6})
    mats["lamp_head"] = make_instance("MI_LampHead", folder, simple, {"Color": (0.55, 0.56, 0.58)}, {"Roughness": 0.35})
    mats["container"] = make_instance("MI_Container", folder, simple, {"Color": (0.12, 0.16, 0.14)}, {"Roughness": 0.6})
    mats["glass"] = make_instance("MI_ShelterGlass", folder, simple, {"Color": (0.6, 0.65, 0.7)}, {"Roughness": 0.05})
    mats["leaves"] = {sp: make_instance("MI_Leaves_" + re.sub(r"[^A-Za-z0-9]", "_", sp), folder, simple, {"Color": tuple(c)})
                      for sp, c in config["species_colors"].items()}
    unreal.EditorAssetLibrary.save_directory(folder)
    log.info("Materials ready: %d low-rise and %d tower facade variants", len(mats["low"]), len(mats["tower"]))
    return mats


# ---------------------------------------------------------------- helpers: level

def actors():
    return unreal.get_editor_subsystem(unreal.EditorActorSubsystem)


def open_fresh_level():
    """Create (or reset) the demo map and make it the current level."""
    les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    if unreal.EditorAssetLibrary.does_asset_exist(MAP_PATH):
        les.load_level(MAP_PATH)
        for a in actors().get_all_level_actors():
            actors().destroy_actor(a)
        log.info("Reset existing level %s", MAP_PATH)
    else:
        les.new_level(MAP_PATH)
        log.info("Created level %s", MAP_PATH)


def spawn_mesh(mesh, label, location=None, rotation=None, scale=None):
    a = actors().spawn_actor_from_object(mesh, location or unreal.Vector(0, 0, 0), rotation or unreal.Rotator(0, 0, 0))
    if a is None:
        return None
    a.set_actor_label(label)
    if scale is not None:
        a.set_actor_scale3d(scale)
    return a


def set_materials(actor, chooser):
    """Override material slots on a StaticMeshActor using chooser(slot_name) -> material or None."""
    comp = actor.get_editor_property("static_mesh_component")
    mesh = comp.get_editor_property("static_mesh")
    for i, sm in enumerate(mesh.get_editor_property("static_materials")):
        mat = chooser(str(sm.get_editor_property("material_slot_name")))
        if mat is not None:
            comp.set_material(i, mat)


def place_imported_meshes(mats):
    """Spawn every imported mesh at the origin (vertices are already in place) and assign materials."""
    rng = random.Random(11)
    placed = {}
    for file_name, sub in MESH_FILES.items():
        meshes = static_meshes_in(import_glb(file_name, sub))
        with unreal.ScopedSlowTask(len(meshes), f"Placing {sub}") as task:
            task.make_dialog(True)
            for mesh in meshes:
                task.enter_progress_frame(1)
                name = mesh.get_name()
                a = spawn_mesh(mesh, name)
                if a is None:
                    continue
                placed[name] = a
                if sub == "Walls":
                    tower = re.search(r"_h(\d+)", name) and int(re.search(r"_h(\d+)", name).group(1)) >= 25
                    variant = rng.choice(mats["tower"] if tower else mats["low"])
                    set_materials(a, lambda slot, v=variant: mats["ground"] if "Ground" in slot else v)
                elif sub == "Streets":
                    def choose(slot):
                        s = slot.lower()
                        return mats["road"] if "road" in s else mats["sidewalk"] if "sidewalk" in s else mats["curb"] if "curb" in s else mats["sea"] if "sea" in s else None
                    set_materials(a, choose)
        log.info("Placed %d meshes from %s", len(meshes), file_name)
    return placed


def calibrate_axes(placed, config):
    """Find how local (east, north) maps to Unreal (X, Y) using known roof centers. Returns a mapping function."""
    refs = config["tallest_building"]["reference_roofs"] + [config["tallest_building"]]
    sums = {"ex": 0.0, "ey": 0.0, "nx": 0.0, "ny": 0.0}
    used = 0
    for r in refs:
        pat = re.compile(re.escape(r["name"]) + r"(?!\d)")
        match = [a for n, a in placed.items() if pat.search(n) and not n.endswith(("_G", "_U"))] or \
                [a for n, a in placed.items() if pat.search(n)]
        if not match:
            continue
        origin, _ = match[0].get_actor_bounds(False)
        sums["ex"] += r["cx"] * origin.x; sums["ey"] += r["cx"] * origin.y
        sums["nx"] += r["cy"] * origin.x; sums["ny"] += r["cy"] * origin.y
        used += 1
    if used < 2:
        log.warning("Axis calibration found %d reference buildings; assuming east=+X, north=-Y", used)
        return lambda e, n, z: unreal.Vector(e * CM, -n * CM, z * CM)
    if abs(sums["ex"]) + abs(sums["ny"]) >= abs(sums["ey"]) + abs(sums["nx"]):
        sx, sy = math.copysign(1, sums["ex"]), math.copysign(1, sums["ny"])
        log.info("Axis calibration (%d refs): east -> %+dX, north -> %+dY", used, sx, sy)
        return lambda e, n, z: unreal.Vector(sx * e * CM, sy * n * CM, z * CM)
    sx, sy = math.copysign(1, sums["nx"]), math.copysign(1, sums["ey"])
    log.info("Axis calibration (%d refs): east -> %+dY, north -> %+dX", used, sy, sx)
    return lambda e, n, z: unreal.Vector(sx * n * CM, sy * e * CM, z * CM)


def yaw_of(to_ue, heading_rad):
    """Unreal yaw (degrees) of a local heading (radians from east, counter-clockwise)."""
    d = to_ue(math.cos(heading_rad), math.sin(heading_rad), 0.0)
    return math.degrees(math.atan2(d.y, d.x))


def place_props(to_ue, mats, config):
    """Trees (species color, real height), lamps, containers and bus stops from data/instances.csv using engine basic shapes."""
    sphere = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Sphere")
    cyl = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Cylinder")
    cube = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Cube")
    rows = list(csv.DictReader(open(os.path.join(PACKAGE_DIR, "data", "instances.csv"), encoding="utf-8")))
    counts = {}

    def put(mesh, label, mat, e, n, z, scale, yaw=0.0):
        a = spawn_mesh(mesh, label, to_ue(e, n, z), unreal.Rotator(0.0, 0.0, yaw), unreal.Vector(*scale))
        if a is not None:
            a.get_editor_property("static_mesh_component").set_material(0, mat)
            a.set_folder_path(f"Props/{label.split('_')[0]}")

    with unreal.ScopedSlowTask(len(rows), "Placing trees, lamps, containers and bus stops") as task:
        task.make_dialog(True)
        for i, r in enumerate(rows):
            task.enter_progress_frame(1)
            kind = r["Type"]
            e, n, z = float(r["X_east_m"]), float(r["Y_north_m"]), float(r["Z_up_m"])
            heading = math.radians(float(r["Heading_deg"] or 0))
            counts[kind] = counts.get(kind, 0) + 1
            if kind == "tree":
                h = max(float(r["Height_m"] or 6), 3.0)
                if r["Kind"] == "Ejemplar seco":
                    put(cyl, f"Tree_{i}", mats["bark"], e, n, z + h / 2, (0.3, 0.3, h))
                    continue
                radius = float(r["Radius_m"] or 0) or min(max(h * 0.4, 1.2), 5.5)
                crown_h = min(max(2 * radius * 0.8, h * 0.4), h * 0.8)
                leaves = mats["leaves"].get(r["Kind"], mats["leaves"]["default"])
                put(sphere, f"Tree_{i}", leaves, e, n, z + h - crown_h / 2, (2 * radius, 2 * radius, crown_h), i * 37.0)
                trunk_h = h - crown_h * 0.6
                put(cyl, f"Trunk_{i}", mats["bark"], e, n, z + trunk_h / 2, (0.25, 0.25, trunk_h))
            elif kind == "lamp":
                yaw = yaw_of(to_ue, heading)
                put(cyl, f"Lamp_{i}", mats["metal"], e, n, z + 4.5, (0.16, 0.16, 9.0))
                put(cube, f"LampArm_{i}", mats["metal"], e + 0.9 * math.cos(heading), n + 0.9 * math.sin(heading), z + 8.9, (1.8, 0.08, 0.08), yaw)
                put(cube, f"LampHead_{i}", mats["lamp_head"], e + 1.7 * math.cos(heading), n + 1.7 * math.sin(heading), z + 8.85, (0.6, 0.28, 0.12), yaw)
            elif kind == "container":
                put(cube, f"Container_{i}", mats["container"], e, n, z + 0.85, (1.9, 1.15, 1.4), yaw_of(to_ue, heading + math.pi / 2))
            elif kind == "bus_stop":
                yaw = yaw_of(to_ue, heading + math.pi / 2)
                if str(r.get("Shelter", "")).lower() == "true":
                    put(cube, f"ShelterRoof_{i}", mats["metal"], e, n, z + 2.5, (3.2, 1.6, 0.08), yaw)
                    put(cube, f"ShelterBack_{i}", mats["glass"], e - 0.75 * math.cos(heading), n - 0.75 * math.sin(heading), z + 1.35, (3.0, 0.05, 2.1), yaw)
                put(cyl, f"StopSign_{i}", mats["metal"], e + 0.6 * math.cos(heading), n + 0.6 * math.sin(heading), z + 1.4, (0.1, 0.1, 2.8))
    log.info("Props placed: %s", counts)


def add_environment(to_ue, config):
    """Sun, sky atmosphere, sky light, fog, clouds, a PlayerStart and the editor camera."""
    sun = actors().spawn_actor_from_class(unreal.DirectionalLight, unreal.Vector(0, 0, 10000), unreal.Rotator(0.0, -40.0, 135.0))
    sun.set_actor_label("Sun")
    try:
        sun.get_editor_property("directional_light_component").set_editor_property("atmosphere_sun_light", True)
    except Exception as exc:
        log.warning("Could not flag sun as atmosphere light: %s", exc)
    for cls, label in ((unreal.SkyAtmosphere, "SkyAtmosphere"), (unreal.ExponentialHeightFog, "HeightFog"),
                       (unreal.VolumetricCloud, "Clouds"), (unreal.SkyLight, "SkyLight")):
        try:
            a = actors().spawn_actor_from_class(cls, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0))
            a.set_actor_label(label)
            if cls is unreal.SkyLight:
                a.get_editor_property("light_component").set_editor_property("real_time_capture", True)
        except Exception as exc:
            log.warning("Could not add %s: %s", label, exc)
    tall = config["tallest_building"]
    start_local = (tall["cx"] + 110.0, tall["cy"] - 220.0, 45.0)  # above the blocks, south-east of More Buceo
    loc = to_ue(*start_local)
    target = to_ue(tall["cx"], tall["cy"], 40.0)
    yaw = math.degrees(math.atan2(target.y - loc.y, target.x - loc.x))
    ps = actors().spawn_actor_from_class(unreal.PlayerStart, loc, unreal.Rotator(0.0, 0.0, yaw))
    ps.set_actor_label("PlayerStart_Buceo")
    try:
        unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).set_level_viewport_camera_info(loc, unreal.Rotator(0.0, -8.0, yaw))
    except Exception as exc:
        log.warning("Could not move the editor camera: %s", exc)
    log.info("Environment added; PlayerStart at %s yaw %.0f", loc, yaw)


def main():
    t0 = time.time()
    log.info("Buceo setup starting. Package: %s | Unreal %s", PACKAGE_DIR, unreal.SystemLibrary.get_engine_version())
    try:
        config = json.load(open(os.path.join(PACKAGE_DIR, "data", "demo_config.json"), encoding="utf-8"))
        open_fresh_level()
        mats = build_materials(config)
        placed = place_imported_meshes(mats)
        to_ue = calibrate_axes(placed, config)
        place_props(to_ue, mats, config)
        add_environment(to_ue, config)
        unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level()
        unreal.EditorAssetLibrary.save_directory(GAME_ROOT)
        log.info("DONE in %.1f min. Open level %s and press Play (Alt+P).", (time.time() - t0) / 60, MAP_PATH)
    except Exception:
        log.exception("Setup failed. Send setup_log.txt to Claude.")
        raise


if __name__ == "__main__":
    main()
