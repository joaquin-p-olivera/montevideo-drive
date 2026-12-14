"""Buceo demo v2 setup for Unreal Engine 5.8: full rebuild with Phase 2 features.

Builds on setup_buceo.py (same package) and adds:
  - ortho texture on terrain and roofs (world-position UVs) and the sunk terrain (no z-fighting with streets),
  - Nanite on buildings and terrain,
  - better procedural trees (clustered crowns, muted species colors) or real tree meshes if you added them from Fab,
  - parked cars along curbs (Fab car meshes if present, simple placeholder cars otherwise),
  - street lamps with real lights (off by day; use toggle_night.py),
  - props merged into a few meshes for performance, exposure/fog polish.
Every feature runs as an isolated step: a failure is logged and the rest continues.
Log: <package>/setup_v2_log.txt
"""
import csv
import logging
import math
import os
import random
import sys
import time

import unreal

PACKAGE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, PACKAGE_DIR)
import setup_buceo as base  # noqa: E402  (materials, import/placement, calibration helpers)

GAME_ROOT = base.GAME_ROOT
CM = base.CM
PARKING_FILL = 0.35
TREE_WORDS = ("tree", "ash", "maple", "oak", "alder", "birch", "linden", "plane", "elm", "poplar", "beech", "hornbeam")
CAR_WORDS = ("car", "vehicle", "sedan", "suv", "hatchback", "taxi", "van")
SKIP_WORDS = ("lod", "impostor", "billboard", "collision", "proxy", "wheel", "door", "tire")


# ---------------------------------------------------------------- logging

def setup_logging():
    """Reuse the base logger but write to setup_v2_log.txt."""
    logger = base.log
    for h in list(logger.handlers):
        if isinstance(h, logging.FileHandler):
            logger.removeHandler(h)
            h.close()
    fh = logging.FileHandler(os.path.join(PACKAGE_DIR, "setup_v2_log.txt"), mode="w", encoding="utf-8")
    fh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    logger.addHandler(fh)
    return logger


log = setup_logging()


def run_step(name, fn, *args, required=False):
    """Run one feature step; log and continue on failure unless it is required."""
    t0 = time.time()
    try:
        result = fn(*args)
        log.info("STEP OK  %-28s %.0fs", name, time.time() - t0)
        return result
    except Exception:
        log.exception("STEP FAIL %s", name)
        if required:
            raise
        return None


# ---------------------------------------------------------------- materials

def build_ortho_material():
    """Ortho texture (imported once) sampled with UVs from world X/Y, using the calibrated layout east=+X, north=-Y."""
    task = unreal.AssetImportTask()
    task.set_editor_property("filename", os.path.join(PACKAGE_DIR, "textures", "ortho_lidar_rgb_25cm.png"))
    task.set_editor_property("destination_path", f"{GAME_ROOT}/Textures")
    task.set_editor_property("destination_name", "T_Ortho")
    task.set_editor_property("automated", True)
    task.set_editor_property("replace_existing", True)
    task.set_editor_property("save", True)
    base.asset_tools().import_asset_tasks([task])
    tex = unreal.EditorAssetLibrary.load_asset(f"{GAME_ROOT}/Textures/T_Ortho")
    try:
        tex.set_editor_property("never_stream", True)
        unreal.EditorAssetLibrary.save_loaded_asset(tex)
    except Exception as exc:
        log.warning("T_Ortho settings not applied: %s", exc)
    mat = base.new_material("M_Ortho_World", f"{GAME_ROOT}/Materials")
    wp = base.expr(mat, unreal.MaterialExpressionWorldPosition, -900, 0)
    x = base.mask(mat, wp, "r", -700, 0)
    y = base.mask(mat, wp, "g", -700, 150)
    custom = base.custom_node(mat, "return float2((X / 100.0 + 200.0) / 400.0, (440.0 + Y / 100.0) / 880.0);", ["X", "Y"], -500, 0)
    custom.set_editor_property("output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT2)
    base.MEL.connect_material_expressions(x, "", custom, "X")
    base.MEL.connect_material_expressions(y, "", custom, "Y")
    sample = base.expr(mat, unreal.MaterialExpressionTextureSample, -250, 0)
    sample.set_editor_property("texture", tex)
    base.MEL.connect_material_expressions(custom, "", sample, "UVs")
    base.MEL.connect_material_property(sample, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    rough = base.expr(mat, unreal.MaterialExpressionConstant, -250, 250)
    rough.set_editor_property("r", 0.85)
    base.MEL.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    base.MEL.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat)
    return mat


def build_extra_materials(mats):
    """Muted leaf colors, car paints, lamp glass."""
    folder = f"{GAME_ROOT}/Materials"
    simple = unreal.EditorAssetLibrary.load_asset(f"{folder}/M_Simple")
    muted = {"Fresno americano": (0.05, 0.10, 0.03), "Fresno europeo": (0.05, 0.10, 0.03), "Paraiso": (0.08, 0.11, 0.03),
             "Parasol de la China": (0.04, 0.09, 0.03), "Tipa": (0.06, 0.10, 0.03), "Jacaranda": (0.16, 0.10, 0.28),
             "Laurel rosa": (0.20, 0.09, 0.12), "Platano": (0.07, 0.11, 0.04), "default": (0.05, 0.09, 0.03)}
    mats["leaves"] = {sp: base.make_instance("MI_Leaves2_" + "".join(ch if ch.isalnum() else "_" for ch in sp), folder, simple,
                                             {"Color": c}, {"Roughness": 0.9}) for sp, c in muted.items()}
    mats["leaves_alt"] = {sp: base.make_instance("MI_Leaves2b_" + "".join(ch if ch.isalnum() else "_" for ch in sp), folder, simple,
                                                 {"Color": (c[0] * 1.35, c[1] * 1.3, c[2] * 1.2)}, {"Roughness": 0.9}) for sp, c in muted.items()}
    paints = [(0.6, 0.6, 0.62), (0.02, 0.02, 0.02), (0.35, 0.36, 0.38), (0.5, 0.05, 0.04), (0.05, 0.12, 0.3), (0.85, 0.85, 0.85), (0.25, 0.22, 0.18)]
    mats["car_paint"] = [base.make_instance(f"MI_CarPaint_{i}", folder, simple, {"Color": c}, {"Roughness": 0.25, "Metallic": 0.5}) for i, c in enumerate(paints)]
    mats["car_glass"] = base.make_instance("MI_CarGlass", folder, simple, {"Color": (0.02, 0.025, 0.03)}, {"Roughness": 0.05, "Metallic": 0.8})
    mats["tyre"] = base.make_instance("MI_Tyre", folder, simple, {"Color": (0.015, 0.015, 0.015)}, {"Roughness": 0.9})
    unreal.EditorAssetLibrary.save_directory(folder)


# ---------------------------------------------------------------- meshes

def place_core(mats, ortho):
    """Import/place buildings, terrain, streets (base logic) and put the ortho on roofs and terrain."""
    placed = base.place_imported_meshes(mats)
    count = 0
    for name, actor in placed.items():
        mesh = actor.get_editor_property("static_mesh_component").get_editor_property("static_mesh")
        path = mesh.get_path_name()
        if ortho is not None and ("/Roofs/" in path or "/Terrain/" in path):
            comp = actor.get_editor_property("static_mesh_component")
            for i in range(len(mesh.get_editor_property("static_materials"))):
                comp.set_material(i, ortho)
            count += 1
    log.info("Ortho applied to %d roof/terrain actors", count)
    return placed


def enable_nanite(placed):
    """Turn on Nanite for building and terrain meshes."""
    done = 0
    for actor in placed.values():
        mesh = actor.get_editor_property("static_mesh_component").get_editor_property("static_mesh")
        path = mesh.get_path_name()
        if not any(k in path for k in ("/Walls/", "/Roofs/", "/Terrain/")):
            continue
        settings = mesh.get_editor_property("nanite_settings")
        if settings.get_editor_property("enabled"):
            continue
        settings.set_editor_property("enabled", True)
        mesh.set_editor_property("nanite_settings", settings)
        unreal.EditorAssetLibrary.save_loaded_asset(mesh)
        done += 1
    log.info("Nanite enabled on %d meshes", done)


def find_assets(words, exclude_root=GAME_ROOT):
    """StaticMesh assets in /Game whose name contains one of `words` (Fab/Megascans imports)."""
    found = []
    for path in unreal.EditorAssetLibrary.list_assets("/Game", recursive=True, include_folder=False):
        if path.startswith(exclude_root):
            continue
        leaf = path.split("/")[-1].split(".")[0].lower()
        if any(w in leaf for w in words) and not any(s in leaf for s in SKIP_WORDS):
            asset = unreal.EditorAssetLibrary.load_asset(path.split(".")[0])
            if isinstance(asset, unreal.StaticMesh):
                found.append(asset)
    return found


def mesh_height_cm(mesh):
    b = mesh.get_bounds()
    return max(b.box_extent.z * 2.0, 1.0)


def spawn(mesh, label, loc, yaw=0.0, scale=(1, 1, 1), mat=None, folder="Props"):
    a = base.actors().spawn_actor_from_object(mesh, loc, unreal.Rotator(0.0, 0.0, yaw))
    if a is None:
        return None
    a.set_actor_label(label)
    a.set_actor_scale3d(unreal.Vector(*scale))
    if mat is not None:
        a.get_editor_property("static_mesh_component").set_material(0, mat)
    a.set_folder_path(folder)
    return a


def rows(file_name):
    return list(csv.DictReader(open(os.path.join(PACKAGE_DIR, "data", file_name), encoding="utf-8")))


def place_trees(to_ue, mats):
    """Fab trees by species if available; otherwise clustered-sphere crowns with muted colors."""
    fab_trees = find_assets(TREE_WORDS)
    sphere = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Sphere")
    cyl = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Cylinder")
    species_mesh = {}
    rng = random.Random(3)
    groups = {"crowns": [], "trunks": []}
    trees = [r for r in rows("instances.csv") if r["Type"] == "tree"]
    log.info("Trees: %d; Fab tree meshes found: %s", len(trees), [m.get_name() for m in fab_trees[:10]])
    with unreal.ScopedSlowTask(len(trees), "Placing trees") as task:
        task.make_dialog(True)
        for i, r in enumerate(trees):
            task.enter_progress_frame(1)
            e, n, z = float(r["X_east_m"]), float(r["Y_north_m"]), float(r["Z_up_m"])
            h = max(float(r["Height_m"] or 6), 3.0)
            kind = r["Kind"] or "default"
            if fab_trees and kind != "Ejemplar seco":
                if kind not in species_mesh:
                    species_mesh[kind] = fab_trees[len(species_mesh) % len(fab_trees)]
                mesh = species_mesh[kind]
                s = h * CM / mesh_height_cm(mesh)
                spawn(mesh, f"Tree_{i}", to_ue(e, n, z), rng.uniform(0, 360), (s, s, s), folder="Trees")
                continue
            if kind == "Ejemplar seco":
                groups["trunks"].append(spawn(cyl, f"Trunk_{i}", to_ue(e, n, z + h / 2), 0, (0.3, 0.3, h), mats["bark"], "Trees"))
                continue
            radius = float(r["Radius_m"] or 0) or min(max(h * 0.38, 1.2), 5.0)
            crown_h = min(max(2 * radius * 0.75, h * 0.4), h * 0.75)
            cz = z + h - crown_h / 2
            leaves = mats["leaves"].get(kind, mats["leaves"]["default"])
            alt = mats["leaves_alt"].get(kind, mats["leaves_alt"]["default"])
            groups["crowns"].append(spawn(sphere, f"Crown_{i}", to_ue(e, n, cz), 0, (1.6 * radius, 1.6 * radius, crown_h * 0.8), leaves, "Trees"))
            for k in range(3):  # three lobes around the core for an irregular silhouette
                ang = rng.uniform(0, 2 * math.pi)
                off = radius * 0.45
                groups["crowns"].append(spawn(sphere, f"Lobe_{i}_{k}", to_ue(e + off * math.cos(ang), n + off * math.sin(ang), cz + rng.uniform(-0.2, 0.25) * crown_h),
                                              0, (radius * 1.1, radius * 1.1, crown_h * 0.6), alt if k % 2 else leaves, "Trees"))
            trunk_h = h - crown_h * 0.55
            groups["trunks"].append(spawn(cyl, f"Trunk_{i}", to_ue(e, n, z + trunk_h / 2), 0, (0.22 + 0.01 * h, 0.22 + 0.01 * h, trunk_h), mats["bark"], "Trees"))
    return groups


def place_street_furniture(to_ue, mats):
    """Lamps (+ spot lights, hidden by day), containers, bus stops."""
    cyl = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Cylinder")
    cube = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Cube")
    groups = {"lamps": [], "containers": [], "stops": []}
    lights = 0
    for i, r in enumerate(rows("instances.csv")):
        kind = r["Type"]
        if kind == "tree":
            continue
        e, n, z = float(r["X_east_m"]), float(r["Y_north_m"]), float(r["Z_up_m"])
        hd = math.radians(float(r["Heading_deg"] or 0))
        if kind == "lamp":
            yaw = base.yaw_of(to_ue, hd)
            groups["lamps"].append(spawn(cyl, f"Lamp_{i}", to_ue(e, n, z + 4.5), 0, (0.16, 0.16, 9.0), mats["metal"], "Lamps"))
            groups["lamps"].append(spawn(cube, f"LampArm_{i}", to_ue(e + 0.9 * math.cos(hd), n + 0.9 * math.sin(hd), z + 8.9), yaw, (1.8, 0.08, 0.08), mats["metal"], "Lamps"))
            groups["lamps"].append(spawn(cube, f"LampHead_{i}", to_ue(e + 1.7 * math.cos(hd), n + 1.7 * math.sin(hd), z + 8.85), yaw, (0.6, 0.28, 0.12), mats["lamp_head"], "Lamps"))
            try:
                light = base.actors().spawn_actor_from_class(unreal.SpotLight, to_ue(e + 1.7 * math.cos(hd), n + 1.7 * math.sin(hd), z + 8.6),
                                                            unreal.Rotator(0.0, -90.0, 0.0))
                light.set_actor_label(f"LampLight_{i}")
                light.set_folder_path("Lamps/Lights")
                comp = light.get_editor_property("spot_light_component")
                comp.set_intensity(40.0)
                comp.set_attenuation_radius(2200.0)
                comp.set_outer_cone_angle(65.0)
                comp.set_inner_cone_angle(35.0)
                comp.set_cast_shadows(False)
                comp.set_light_color(unreal.LinearColor(1.0, 0.84, 0.67, 1.0))
                comp.set_visibility(False)  # day: off (toggle_night.py turns them on)
                lights += 1
            except Exception as exc:
                if lights == 0:
                    log.warning("Lamp lights not created: %s", exc)
        elif kind == "container":
            groups["containers"].append(spawn(cube, f"Container_{i}", to_ue(e, n, z + 0.85), base.yaw_of(to_ue, hd + math.pi / 2), (1.9, 1.15, 1.4), mats["container"], "Containers"))
        elif kind == "bus_stop":
            yaw = base.yaw_of(to_ue, hd + math.pi / 2)
            if str(r.get("Shelter", "")).lower() == "true":
                groups["stops"].append(spawn(cube, f"ShelterRoof_{i}", to_ue(e, n, z + 2.5), yaw, (3.2, 1.6, 0.08), mats["metal"], "BusStops"))
                groups["stops"].append(spawn(cube, f"ShelterBack_{i}", to_ue(e - 0.75 * math.cos(hd), n - 0.75 * math.sin(hd), z + 1.35), yaw, (3.0, 0.05, 2.1), mats["glass"], "BusStops"))
            groups["stops"].append(spawn(cyl, f"StopSign_{i}", to_ue(e + 0.6 * math.cos(hd), n + 0.6 * math.sin(hd), z + 1.4), 0, (0.1, 0.1, 2.8), mats["metal"], "BusStops"))
    log.info("Street furniture: %s; lamp lights: %d", {k: len(v) for k, v in groups.items()}, lights)
    return groups


def place_cars(to_ue, mats):
    """Parked cars on ~35% of curb spots: Fab car meshes if available, simple box cars otherwise."""
    fab_cars = find_assets(CAR_WORDS)
    cube = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Cube")
    cyl = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Cylinder")
    rng = random.Random(9)
    spots = [r for r in rows("parking_spots.csv") if rng.random() < PARKING_FILL]
    log.info("Parked cars: %d; Fab car meshes found: %s", len(spots), [m.get_name() for m in fab_cars[:10]])
    group = []
    for i, r in enumerate(spots):
        e, n, z = float(r["X_east_m"]), float(r["Y_north_m"]), float(r["Z_up_m"])
        hd = math.radians(float(r["Heading_deg"])) + (math.pi if rng.random() < 0.5 else 0.0)
        yaw = base.yaw_of(to_ue, hd)
        if fab_cars:
            mesh = rng.choice(fab_cars)
            spawn(mesh, f"Car_{i}", to_ue(e, n, z + 0.02), yaw, folder="Cars")
            continue
        paint = rng.choice(mats["car_paint"])
        length, width = rng.uniform(3.9, 4.6), rng.uniform(1.7, 1.85)
        group.append(spawn(cube, f"CarBody_{i}", to_ue(e, n, z + 0.62), yaw, (length, width, 0.75), paint, "Cars"))
        fwd = (math.cos(hd), math.sin(hd))
        group.append(spawn(cube, f"CarCabin_{i}", to_ue(e - 0.25 * fwd[0], n - 0.25 * fwd[1], z + 1.25), yaw, (length * 0.55, width * 0.92, 0.55), mats["car_glass"], "Cars"))
        for sx in (-1, 1):
            for sy in (-1, 1):
                wx = e + sx * length * 0.32 * fwd[0] - sy * width * 0.45 * fwd[1]
                wy = n + sx * length * 0.32 * fwd[1] + sy * width * 0.45 * fwd[0]
                w = spawn(cyl, f"Wheel_{i}_{sx}_{sy}", to_ue(wx, wy, z + 0.33), yaw, (0.66, 0.66, 0.22), mats["tyre"], "Cars")
                if w is not None:
                    rot = w.get_actor_rotation()
                    w.set_actor_rotation(unreal.Rotator(90.0, rot.pitch, rot.yaw), False)
                group.append(w)
    return {"cars": group}


def merge_groups(groups):
    """Merge many small prop actors into one mesh per group (big draw-call / actor-count win)."""
    sub = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
    for name, actors in groups.items():
        actors = [a for a in actors if a is not None]
        if len(actors) < 20:
            continue
        opts = unreal.MergeStaticMeshActorsOptions()
        opts.set_editor_property("destroy_source_actors", True)
        opts.set_editor_property("spawn_merged_actor", True)
        opts.set_editor_property("new_actor_label", f"Merged_{name}")
        opts.set_editor_property("base_package_name", f"{GAME_ROOT}/Merged/SM_Merged_{name}")
        t0 = time.time()
        merged = sub.merge_static_mesh_actors(actors, opts)
        log.info("Merged %d actors into %s in %.0fs", len(actors), merged.get_actor_label() if merged else None, time.time() - t0)


def polish_environment(to_ue, config):
    """Base sun/sky/fog/clouds/PlayerStart plus a post-process volume that tames exposure."""
    base.add_environment(to_ue, config)
    ppv = base.actors().spawn_actor_from_class(unreal.PostProcessVolume, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0))
    ppv.set_actor_label("PostProcess_Global")
    ppv.set_editor_property("unbound", True)
    settings = ppv.get_editor_property("settings")
    for prop, value in (("override_auto_exposure_bias", True), ("auto_exposure_bias", -0.7),
                        ("override_bloom_intensity", True), ("bloom_intensity", 0.4)):
        try:
            settings.set_editor_property(prop, value)
        except Exception as exc:
            log.warning("Post-process %s not set: %s", prop, exc)
    ppv.set_editor_property("settings", settings)
    for a in base.actors().get_all_level_actors():
        if isinstance(a, unreal.ExponentialHeightFog):
            try:
                comp = a.get_editor_property("component")
                comp.set_editor_property("fog_density", 0.015)
                comp.set_editor_property("fog_height_falloff", 0.15)
            except Exception as exc:
                log.warning("Fog not tuned: %s", exc)


def main():
    t0 = time.time()
    log.info("Buceo v2 setup starting | Unreal %s", unreal.SystemLibrary.get_engine_version())
    config = __import__("json").load(open(os.path.join(PACKAGE_DIR, "data", "demo_config.json"), encoding="utf-8"))
    run_step("open level", base.open_fresh_level, required=True)
    mats = run_step("base materials", base.build_materials, config, required=True)
    run_step("extra materials", build_extra_materials, mats)
    ortho = run_step("ortho material", build_ortho_material)
    placed = run_step("buildings/terrain/streets", place_core, mats, ortho, required=True)
    to_ue = run_step("axis calibration", base.calibrate_axes, placed, config, required=True)
    run_step("nanite", enable_nanite, placed)
    groups = {}
    for name, fn in (("trees", place_trees), ("street furniture", place_street_furniture), ("parked cars", place_cars)):
        g = run_step(name, fn, to_ue, mats)
        if g:
            groups.update(g)
    run_step("environment", polish_environment, to_ue, config)
    unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level()
    run_step("merge props", merge_groups, groups)
    unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level()
    unreal.EditorAssetLibrary.save_directory(GAME_ROOT)
    log.info("DONE in %.1f min. Open %s. Night mode: run toggle_night.py from Tools > Execute Python Script.",
             (time.time() - t0) / 60, base.MAP_PATH)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        log.exception("Setup v2 failed. Send setup_v2_log.txt to Claude.")
        raise
