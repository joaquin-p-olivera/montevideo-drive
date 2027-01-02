"""Blender 4.3: blender -b -t 2 --factory-startup -P chair_blender.py -- /tmp/chairs
Original café chair in metres. Export editable masters and compact quad data for
the shared interior atlas. Origin at floor centre, looking towards Blender -Y.
"""

import json
import sys
from pathlib import Path

import bpy

output = Path(sys.argv[-1])
output.mkdir(parents=True, exist_ok=True)


def build(far):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    verts, faces, finishes = [], [], []

    def sweep(key, rings, closed=True):
        n = len(rings[0])
        offset = len(verts)
        for ring in rings:
            verts.extend(ring)
        for j in range(len(rings) - 1):
            for i in range(n):
                a = offset + n * j + i
                b = offset + n * j + (i + 1) % n
                faces.append((a, b, b + n, a + n))
        if closed:
            for i in range(1, n - 1, 2):
                cap = [offset + k for k in (0, i, i + 1, i + 2)]
                faces.append(cap[::-1])
                faces.append([k + n * (len(rings) - 1) for k in cap])
        finishes.extend([key] * (len(faces) - len(finishes)))

    # Splayed steel uprights run through the seat directly into the crest.
    # Tube ends rest against the floor and terminate inside timber/upholstery.
    for side in (-1, 1):
        for rear in (False, True):
            rings = []
            top = (0.145, 0.154, 0.855) if rear else (0.134, -0.132, 0.443)
            for x, y, h in [(0.154, 0.141 if rear else -0.153, 0), top]:
                rings.append(
                    [
                        (side * x + a * 0.0145, y + b * 0.0145, h)
                        for a, b in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
                    ]
                )
            sweep("iron", rings, False)

    outline = (
        [(-0.18, -0.192), (0.18, -0.192)]
        if far
        else [(-0.18, -0.157), (-0.145, -0.192), (0.145, -0.192), (0.18, -0.157)]
    )
    outline += [(0.173, 0.18), (-0.173, 0.18)]
    sweep("oak", [[(x, y, h) for x, y in outline] for h in (0.42, 0.48)])

    # Centre bows back and rises above the shoulders. Keep the grip open.
    rings = []
    for x in [-0.1835, 0.1835] if far else [-0.1835, 0, 0.1835]:
        y = 0.177 if x == 0 else 0.148
        low, high = (0.67, 0.907) if x == 0 or far else (0.64, 0.877)
        rings.append(
            [
                (x, y - 0.022, low),
                (x, y + 0.022, low),
                (x, y + 0.022, high),
                (x, y - 0.022, high),
            ]
        )
    sweep("wine", rings)
    name = "chair-far" if far else "chair"
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    assert not mesh.validate()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    for key, color, metal, rough in [
        ("iron", "282d31", 0.55, 0.49),
        ("oak", "a86739", 0, 0.59),
        ("wine", "973327", 0, 0.67),
    ]:
        mat = bpy.data.materials.new(key)
        mat.use_nodes = True
        node = mat.node_tree.nodes.get("Principled BSDF")
        node.inputs["Base Color"].default_value = [
            pow(c / 255, 2.2) for c in bytes.fromhex(color)
        ] + [1]
        node.inputs["Metallic"].default_value = metal
        node.inputs["Roughness"].default_value = rough
        mesh.materials.append(mat)
    for polygon, key in zip(mesh.polygons, finishes, strict=True):
        polygon.material_index = mesh.materials.find(key)
    bpy.ops.wm.save_as_mainfile(filepath=str(output / (name + ".blend")), compress=True)
    bpy.ops.export_scene.gltf(
        filepath=str(output / (name + ".glb")), export_format="GLB"
    )
    coords = [
        [round(float(c), 5) for c in (v.co.x, v.co.z, -v.co.y)] for v in mesh.vertices
    ]
    return [coords, [[finishes[p.index], *p.vertices] for p in mesh.polygons]]


(output / "chair.json").write_text(
    json.dumps([build(False), build(True)], separators=(",", ":")) + "\n"
)
