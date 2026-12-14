"""Re-import the terrain (now sunk 45 cm under roads/sidewalks) and re-apply the world-UV ortho material.

Run with -ExecutePythonScript after copying the new meshes/terrain.glb into the package.
"""
import logging
import os

import unreal

PACKAGE_DIR = os.path.dirname(os.path.abspath(__file__))
GAME_ROOT = "/Game/Buceo"
MAP_PATH = f"{GAME_ROOT}/Maps/Buceo_Demo"


def setup_logging():
    logger = logging.getLogger("buceo_terrain")
    logger.setLevel(logging.INFO)
    logger.handlers.clear()
    fh = logging.FileHandler(os.path.join(PACKAGE_DIR, "fix_terrain_log.txt"), mode="w", encoding="utf-8")
    fh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    logger.addHandler(fh)
    return logger


log = setup_logging()


def reimport_terrain():
    """Import terrain.glb over the existing terrain assets; return the new StaticMesh."""
    task = unreal.AssetImportTask()
    task.set_editor_property("filename", os.path.join(PACKAGE_DIR, "meshes", "terrain.glb"))
    task.set_editor_property("destination_path", f"{GAME_ROOT}/Terrain")
    task.set_editor_property("automated", True)
    task.set_editor_property("replace_existing", True)
    task.set_editor_property("save", True)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    meshes = [unreal.EditorAssetLibrary.load_asset(p) for p in unreal.EditorAssetLibrary.list_assets(f"{GAME_ROOT}/Terrain", recursive=True)]
    meshes = [m for m in meshes if isinstance(m, unreal.StaticMesh)]
    log.info("Terrain meshes after import: %s", [m.get_name() for m in meshes])
    if not meshes:
        raise RuntimeError("No StaticMesh found in /Game/Buceo/Terrain after import")
    return meshes[0]


def apply(mesh):
    """Point the terrain actor(s) at the new mesh and give every slot the ortho material."""
    mat = unreal.EditorAssetLibrary.load_asset(f"{GAME_ROOT}/Materials/M_Ortho_World")
    sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    count = 0
    for a in sub.get_all_level_actors():
        if not isinstance(a, unreal.StaticMeshActor):
            continue
        comp = a.get_editor_property("static_mesh_component")
        current = comp.get_editor_property("static_mesh")
        if current is None or "/Terrain/" not in current.get_path_name():
            continue
        comp.set_static_mesh(mesh)
        if mat is not None:
            for i in range(len(mesh.get_editor_property("static_materials"))):
                comp.set_material(i, mat)
        count += 1
    log.info("Updated %d terrain actor(s); ortho material %s", count, "applied" if mat else "NOT FOUND (run fix_ortho.py)")


def main():
    try:
        les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        les.load_level(MAP_PATH)
        apply(reimport_terrain())
        les.save_current_level()
        log.info("DONE")
    except Exception:
        log.exception("fix_terrain failed. Send fix_terrain_log.txt to Claude.")
        raise


if __name__ == "__main__":
    main()
