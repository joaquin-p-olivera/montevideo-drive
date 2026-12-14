"""Apply the LiDAR ortho texture to terrain and roofs using world-position UVs (independent of imported UVs).

Run after setup_buceo.py, with the demo level open or via -ExecutePythonScript.
Mapping (from the setup's axis calibration): east -> +X, north -> -Y; demo area 400 x 880 m centered at the origin.
"""
import logging
import os

import unreal

PACKAGE_DIR = os.path.dirname(os.path.abspath(__file__))
GAME_ROOT = "/Game/Buceo"
MAP_PATH = f"{GAME_ROOT}/Maps/Buceo_Demo"
SIZE_X_M, SIZE_Y_M = 400.0, 880.0
MEL = unreal.MaterialEditingLibrary


def setup_logging():
    logger = logging.getLogger("buceo_fix")
    logger.setLevel(logging.INFO)
    logger.handlers.clear()
    fh = logging.FileHandler(os.path.join(PACKAGE_DIR, "fix_ortho_log.txt"), mode="w", encoding="utf-8")
    fh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    logger.addHandler(fh)
    return logger


log = setup_logging()


def import_texture():
    """Import the ortho PNG as a non-streaming sRGB texture."""
    task = unreal.AssetImportTask()
    task.set_editor_property("filename", os.path.join(PACKAGE_DIR, "textures", "ortho_lidar_rgb_25cm.png"))
    task.set_editor_property("destination_path", f"{GAME_ROOT}/Textures")
    task.set_editor_property("destination_name", "T_Ortho")
    task.set_editor_property("automated", True)
    task.set_editor_property("replace_existing", True)
    task.set_editor_property("save", True)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    tex = unreal.EditorAssetLibrary.load_asset(f"{GAME_ROOT}/Textures/T_Ortho")
    try:
        tex.set_editor_property("never_stream", True)
        tex.set_editor_property("srgb", True)
        unreal.EditorAssetLibrary.save_loaded_asset(tex)
    except Exception as exc:
        log.warning("Texture settings not applied: %s", exc)
    log.info("Texture imported: %s", tex)
    return tex


def build_ortho_material(tex):
    """Material sampling T_Ortho with UVs computed from world X/Y (cm)."""
    tools = unreal.AssetToolsHelpers.get_asset_tools()
    path = f"{GAME_ROOT}/Materials/M_Ortho_World"
    mat = unreal.EditorAssetLibrary.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else \
        tools.create_asset("M_Ortho_World", f"{GAME_ROOT}/Materials", unreal.Material, unreal.MaterialFactoryNew())
    MEL.delete_all_material_expressions(mat)
    wp = MEL.create_material_expression(mat, unreal.MaterialExpressionWorldPosition, -900, 0)
    masks = []
    for ch, y in (("r", 0), ("g", 150)):
        m = MEL.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -700, y)
        for c in "rgba":
            m.set_editor_property(c, c == ch)
        MEL.connect_material_expressions(wp, "", m, "")
        masks.append(m)
    custom = MEL.create_material_expression(mat, unreal.MaterialExpressionCustom, -500, 0)
    custom.set_editor_property("code", f"return float2((X / 100.0 + {SIZE_X_M / 2}) / {SIZE_X_M}, ({SIZE_Y_M / 2} + Y / 100.0) / {SIZE_Y_M});")
    custom.set_editor_property("output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT2)
    inputs = []
    for n in ("X", "Y"):
        ci = unreal.CustomInput()
        ci.set_editor_property("input_name", n)
        inputs.append(ci)
    custom.set_editor_property("inputs", inputs)
    MEL.connect_material_expressions(masks[0], "", custom, "X")
    MEL.connect_material_expressions(masks[1], "", custom, "Y")
    sample = MEL.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -250, 0)
    sample.set_editor_property("texture", tex)
    MEL.connect_material_expressions(custom, "", sample, "UVs")
    MEL.connect_material_property(sample, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    rough = MEL.create_material_expression(mat, unreal.MaterialExpressionConstant, -250, 250)
    rough.set_editor_property("r", 0.85)
    MEL.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat)
    log.info("Material M_Ortho_World built")
    return mat


def apply_to_actors(mat):
    """Assign the ortho material to every slot of terrain and roof meshes."""
    sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    count = 0
    for a in sub.get_all_level_actors():
        if not isinstance(a, unreal.StaticMeshActor):
            continue
        comp = a.get_editor_property("static_mesh_component")
        mesh = comp.get_editor_property("static_mesh")
        if mesh is None:
            continue
        path = mesh.get_path_name()
        if "/Roofs/" in path or "/Terrain/" in path:
            for i in range(len(mesh.get_editor_property("static_materials"))):
                comp.set_material(i, mat)
            count += 1
    log.info("Ortho material applied to %d actors", count)


def main():
    try:
        les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        les.load_level(MAP_PATH)
        mat = build_ortho_material(import_texture())
        apply_to_actors(mat)
        les.save_current_level()
        log.info("DONE")
    except Exception:
        log.exception("fix_ortho failed. Send fix_ortho_log.txt to Claude.")
        raise


if __name__ == "__main__":
    main()
