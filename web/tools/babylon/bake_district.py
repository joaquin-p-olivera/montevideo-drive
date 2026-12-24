"""Bake the district study assets with Blender 4.3 in background mode."""
from collections import defaultdict
import gzip
import hashlib
from pathlib import Path
import struct
import sys
import tempfile

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from prepare_concept import export

DEST = Path(__file__).resolve().parents[2] / 'public/models/buceo'
INPUT = Path(sys.argv[sys.argv.index('--') + 1])
DIGEST = {
    'people': 'b7001eaeea8254bd44773bcd247e78696d94169388fbb2a1800fc69434e777d9',
    'truck': '09371b34608116de5842d23abe260bf11acf3e1554daf334a647eb566eee5c49',
}


def load(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if name == 'concept':
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'gt.glb'
            path.write_bytes(gzip.decompress((DEST / 'concept.glb.gz').read_bytes()))
            bpy.ops.import_scene.gltf(filepath=str(path))
    else:
        path = INPUT / (name + '.glb')
        if hashlib.sha256(path.read_bytes()).hexdigest() != DIGEST[name]:
            raise ValueError('Unexpected model ' + name)
        bpy.ops.import_scene.gltf(filepath=str(path.resolve()))


def mesh(obj):
    return obj.evaluated_get(bpy.context.evaluated_depsgraph_get())


def actor():
    # Skin once offline. The renderer selects baked poses on the original
    # topology. Material IDs come from the skeleton, without the logo atlas.
    load('people')
    body = bpy.data.objects['Cesium_Man']
    ids = []
    neck = []
    for v in body.data.vertices:
        joint = body.vertex_groups[max(v.groups, key=lambda g: g.weight).group].name
        z = (body.matrix_world @ v.co).z
        neck.append('neck' in joint)
        if 'neck' in joint:
            part = 3 if z > 1.418 else 2
        elif 'leg' in joint:
            part = 4 if z < .095 else 1
        elif 'arm' in joint and ('_3_' in joint or '_2_' in joint and 'L_' in joint):
            part = 2
        else:
            part = 0
        ids.append(part)
    body.data.calc_loop_triangles()
    tri = np.array([t.vertices[:] for t in body.data.loop_triangles], dtype='<u2')
    frames = 20
    data = bytearray(struct.pack('<4sIII', b'WALK', len(ids), len(tri), frames))
    data.extend(tri.tobytes())
    data.extend(bytes(ids))
    data.extend(bytes(-len(data) % 2))
    for i in range(frames):
        frame = 1 + i * 47 / frames
        bpy.context.scene.frame_set(int(frame), subframe=frame % 1)
        m = mesh(body)
        verts = m.data.vertices
        p = np.array([m.matrix_world @ v.co for v in verts])
        n = np.array([m.matrix_world.to_3x3() @ v.normal for v in verts])
        # Blender -Y is forward. Compress the high running stride towards
        # the support foot, keeping the grounded sole on the walk.
        p[:, 2] -= p[:, 2].min()
        # The source has a spherical helmet. Narrow it around its animated
        # centre, blending through the neck and retaining the sole datum.
        skull = np.array(neck) & (p[:, 2] > p[:, 2].max() - .26)
        pivot = .5 * (p[skull].max(axis=0) + p[skull].min(axis=0))
        weight = np.clip((p[:, 2] - pivot[2] + .20) / .10, 0, 1)[:, None]
        scale = 1 - weight * [.54, .42, .22]
        p = pivot + (p - pivot) * scale
        n /= scale
        n /= np.maximum(.0001, np.linalg.norm(n, axis=1, keepdims=True))
        p[:, 1] *= .73 + .27 * np.clip(p[:, 2], 0, 1)
        xyz = p[:, [1, 2, 0]] * [-1.15, 1.16, 1.13]
        normal = n[:, [1, 2, 0]] * [-1, 1, 1]
        data.extend(np.rint(xyz * 10000).astype('<i2').tobytes())
        data.extend(np.rint(normal * 127).astype('i1').tobytes())
        data.extend(bytes(-len(data) % 2))
    (DEST / 'walk.bin.gz').write_bytes(gzip.compress(data, mtime=0))


def fleet():
    groups = defaultdict(list)
    for name in ['truck', 'concept']:
        load(name)
        for obj in bpy.context.scene.objects:
            if obj.type != 'MESH' or obj.name.startswith('Wheel') or obj.name in ('tyre', 'alloy'):
                continue
            if name == 'concept':
                # Remove split export vertices before quadric reduction.
                bpy.context.view_layer.objects.active = obj
                merge = obj.modifiers.new('Weld', 'WELD')
                merge.merge_threshold = .00015
                simplify = obj.modifiers.new('Traffic budget', 'DECIMATE')
                simplify.ratio = {'paint': .2, 'roof': .1, 'glass': .2, 'trim': .048}.get(obj.name, .55)
            m = mesh(obj)
            m.data.calc_loop_triangles()
            verts = m.data.vertices
            pos = np.array([m.matrix_world @ v.co for v in verts])
            norm = np.array([m.matrix_world.to_3x3() @ v.normal for v in verts])
            if name == 'concept':
                p = pos[:, [0, 2, 1]] * [1, 1.27, -1]
                n = norm[:, [0, 2, 1]] * [1, 1/1.27, -1]
            else:
                p = pos[:, [1, 2, 0]] * [-.90, .72, .79]
                n = norm[:, [1, 2, 0]] * [-1/.90, 1/.72, 1/.79]
            n /= np.maximum(.0001, np.linalg.norm(n, axis=1, keepdims=True))
            colors = {'body': [29, 31, 33], 'paint': [235, 235, 235], 'glass': [230]*3,
                      'rear': [237, 222, 216], 'front': [237, 234, 219]}
            faces = defaultdict(list)
            for t in m.data.loop_triangles:
                f = t.vertices[:]
                if name == 'truck':
                    x, y, z = p[list(f)].mean(axis=0)
                    key = 'glass' if t.material_index == 2 else 'body' if t.material_index == 1 or y < .47 else 'paint'
                    if .42 < y < .72 and abs(z) > .48 and abs(x) > 2.05:
                        key = 'rear' if x < 0 else 'front'
                else:
                    key = obj.name if obj.name in colors else 'body'
                faces[key].append(f)
            for key, triangles in faces.items():
                use, index = np.unique(np.array(triangles).ravel(), return_inverse=True)
                rgb = np.tile(colors[key], (len(use), 1))
                if obj.name == 'chrome':
                    rgb[:] = [165, 168, 172]
                groups[('van-' if name == 'truck' else 'sedan-') + key].append(
                    (p[use], n[use], rgb, index.reshape((-1, 1))))
    for key, parts in groups.items():
        print(key, sum(len(v[3]) for v in parts))
    result = export(groups, 'Cesium 2017 and Darmstadt Graphics Group GmbH 2024, CC BY 4.0')
    (DEST / 'district.glb.gz').write_bytes(gzip.compress(result, mtime=0))


if __name__ == '__main__':
    actor()
    fleet()
