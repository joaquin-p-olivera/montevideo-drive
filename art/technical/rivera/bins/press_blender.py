"""Blender 4.3 headless. Original folded galvanized sheet for steel LOD 0/1.

blender -b --factory-startup -P press_blender.py -- /tmp/press
The kit keeps its pivot, lid, badges, pedals, reflectors, wheels and corner posts.
"""

import itertools
import json
import sys
from pathlib import Path

import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
out = Path(sys.argv[-1])
out.mkdir(parents=True, exist_ok=True)
verts, faces = [], []


def panel(points):
    ids = []
    for x, h, z in points:
        pt = (round(x, 6), round(-z, 6), round(h, 6))
        if pt not in verts:
            verts.append(pt)
        ids.append(verts.index(pt))
    faces.append(ids)


def width(y):
    return 0.852 + (y - 0.185) * 0.038 / 0.975


def depth(y):
    return 0.522 + (y - 0.185) * 0.042 / 0.975


for side in (-1, 1):
    # Fold eight rectangular rails into the hopper, keeping four ribs per face.
    # Their ends disappear inside the existing reflector posts at |x|=.763.
    profile = [(0.185, 0, 0.742)]
    for i in range(1, 5):
        y = 0.185 + 0.195 * i
        profile.extend([(y - 0.035, 0, 0.77), (y, 0.022, 0.77), (y + 0.035, 0, 0.77)])
    profile.append((1.16, 0, 0.78))

    def edge(row, side=side):
        h, rise, w = row
        return [(side * x, h, side * (depth(h) + rise)) for x in (-w, w)]

    for a, b in itertools.pairwise(profile):
        panel(edge(a) + edge(b)[::-1])

    # Two swaged fields flank the hinge arm, with a flat bridge between them.
    def p(u, h, inset=0, side=side):
        return (side * (width(h) - inset), h, -side * u)

    panel([p(-0.07, 0.185), p(0.07, 0.185), p(0.07, 1.16), p(-0.07, 1.16)])
    for s in (-1, 1):
        rim = [
            p(0.07 * s, 0.185),
            p(0.412 * s, 0.185),
            p(0.454 * s, 1.16),
            p(0.07 * s, 1.16),
        ]
        well = [
            p(0.105 * s, 0.304, 0.033),
            p(0.348 * s, 0.304, 0.033),
            p(0.398 * s, 1.036, 0.033),
            p(0.105 * s, 1.036, 0.033),
        ]
        if s < 0:
            rim.reverse()
            well.reverse()
        panel(well)
        for j in range(4):
            panel([rim[j - 1], rim[j], well[j], well[j - 1]])
    panel(
        [
            (0.742 * side, 0.185, 0.522 * side),
            (0.852 * side, 0.185, 0.412 * side),
            (0.89 * side, 1.16, 0.454 * side),
            (0.78 * side, 1.16, 0.564 * side),
        ]
    )
    panel(
        [
            (0.852 * side, 0.185, -0.412 * side),
            (0.742 * side, 0.185, -0.522 * side),
            (0.78 * side, 1.16, -0.564 * side),
            (0.89 * side, 1.16, -0.454 * side),
        ]
    )

mesh = bpy.data.meshes.new("Folded zinc")
mesh.from_pydata(verts, [], faces)
assert not mesh.validate() and len(mesh.polygons) == 52
obj = bpy.data.objects.new(mesh.name, mesh)
bpy.context.collection.objects.link(obj)
bpy.context.view_layer.objects.active = obj
obj.select_set(True)
mat = bpy.data.materials.new("Zinc")
mat.use_nodes = True
s = mat.node_tree.nodes.get("Principled BSDF").inputs
s["Base Color"].default_value = (0.294, 0.307, 0.32, 1)
s["Roughness"].default_value = 150 / 255
s["Metallic"].default_value = 94 / 255
mesh.materials.append(mat)
bpy.ops.wm.save_as_mainfile(filepath=str(out / "press.blend"), compress=True)
bpy.ops.export_scene.gltf(filepath=str(out / "press.glb"), export_format="GLB")
xyz = [[round(float(t), 6) for t in (v.co.x, v.co.z, -v.co.y)] for v in mesh.vertices]
(out / "press.json").write_text(
    json.dumps([xyz, [list(p.vertices) for p in mesh.polygons]], separators=(",", ":"))
    + "\n"
)
