"""Run in Blender background mode. Decimate each panel independently."""

from pathlib import Path
import sys
import bpy
import numpy as np

folder = Path(sys.argv[-1])
mesh = bpy.data.meshes.new("Panel")
obj = bpy.data.objects.new("Panel", mesh)
bpy.context.collection.objects.link(obj)
modifier = obj.modifiers.new("LOD", "DECIMATE")
modifier.use_collapse_triangulate = True
for file in sorted(folder.glob("panel*.npz")):
    with np.load(file) as d:
        mesh.clear_geometry()
        mesh.from_pydata(d["points"].tolist(), [], d["faces"].tolist())
        mesh.update()
        for lod, count in enumerate(d["counts"]):
            if not count:
                continue
            modifier.ratio = min(1, float(count) / len(mesh.polygons))
            result = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
            vertices = np.empty(len(result.vertices) * 3, dtype=np.float32)
            result.vertices.foreach_get("co", vertices)
            faces = np.empty(len(result.loop_triangles) * 3, dtype=np.int32)
            result.loop_triangles.foreach_get("vertices", faces)
            np.savez(
                folder / f"{lod}-{file.name}",
                v=vertices.reshape(-1, 3),
                f=faces.reshape(-1, 3),
            )
