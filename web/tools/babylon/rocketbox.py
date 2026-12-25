"""Convert the MIT Rocketbox adult and motion files into a standalone glTF 2.0 skin.

Run with Blender 4.3, ImageMagick and the input directory documented in PEOPLE.md.
"""
import hashlib
import json
from math import pi
from pathlib import Path
import struct
import subprocess
import sys

import bpy
from mathutils import Matrix
import numpy as np

OUT = Path(__file__).resolve().parents[2] / 'public/models/buceo/rocketbox'
REVISION = '0943055db6ec570bcef9f2c8b41c9e5467c808f9'
MODELS = {'commuter': ('Male_Adult_07.fbx','m013','civilian.glb'),
          'resident': ('Female_Adult_09.fbx','f009','resident.glb')}
CLIPS = {'wait': 'm_idle_look_around_01.max.fbx', 'walk': 'm_walk_neutral_01.max.fbx',
         'left': 'm_turn_left_90.max.fbx', 'right': 'm_turn_right_90.max.fbx'}
SOURCES = {
    'Female_Adult_09.fbx': '44874e79c90d36a84ca754c14d56e893ac21dff1',
    'f009_body_specular.tga': 'b104004ae06e36c4c6c160b3720ffc70f7f3b21f',
    'f009_body_color.tga': 'a1f63096b3e712c07c6812315f74f4abb79c1fd9',
    'f009_body_normal.tga': '3a12915026c7939a4ad37616d9d9bbf4f8b40d20',
    'f009_head_color.tga': '946e89b15a23173457d17ae3a7e6627d3e5b2166',
    'f009_head_normal.tga': 'ffce60e5e001b7532ef841fce106446feed5ffc9',
    'f009_head_specular.tga': '32a55874a3896f1fb639c1e76a8badb2e88d57d0',
    'f009_opacity_color.tga': 'fef407c359ae03e257944ec1b530cdd1b1f921ea',
    'f_idle_look_around_01.max.fbx': 'a23f356924457936d90f2c5408d00bba343ae39f',
    'f_turn_left_90.max.fbx': '11d36f20f09571a8ed0b31cd7ed7e6303e5c2b54',
    'f_walk_neutral_01.max.fbx': 'c4e604bcbcf46b032533707f2b10a7c4d0b4811c',
    'f_turn_right_90.max.fbx': 'bf136ec45209290edb5ab2e64a03eed30c5aed61',

    'm_idle_look_around_01.max.fbx': 'c3c15a1c8b682a13533ea515aa77c44b6476c4b1',
    'm_walk_neutral_01.max.fbx': '33955a38a7db608935477e7a0fd605dee5230c0c',
    'm_turn_left_90.max.fbx': '20cc2e386451461657cef25cb385e5267b096316',
    'Male_Adult_07.fbx': '58490c5a1483e873c00ad9114ebef5b5eff3eab6',
    'm_turn_right_90.max.fbx': '948d02d7f32111cd5a363992fcf357e4e87a9e8c',
    'm013_body_color.tga': 'cc86e5dd5fd1247fc15b6965c7e95876ae4074ac',
    'm013_head_color.tga': '3a4039e40d02b39fe4de0321d597b3cea42d7556',
    'm013_body_normal.tga': '24ad96a084439b9ef03170727d2fbf845a0a1c5c',
    'm013_body_specular.tga': '2ae13de2342cb50dc84e495cde9a2ba75499ad58',
    'm013_head_normal.tga': '1448c90183f81d45beb1e973f0690f5d19a7a459',
    'm013_head_specular.tga': '1679def9ca25cad1c2196701fee08111ed5bdfc3',
    'm013_opacity_color.tga': '5885f9f683f682ab666290503b3503010fbab8aa',
}
Y_UP = Matrix.Rotation(-pi/2, 4, 'X')
METRES = Matrix.Scale(100, 4)


def check(folder, files):
    for name in files:
        sha = SOURCES[name]
        raw = (folder/name).read_bytes()
        if hashlib.sha1(f'blob {len(raw)}\0'.encode()+raw).hexdigest() != sha:
            raise ValueError(f'Expected {name} from Microsoft-Rocketbox {REVISION}')


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(path), use_image_search=False)
    return bpy.data.objects['Bip01']


def relative(matrices, parents):
    for name, parent in parents.items():
        world = matrices[name]
        yield matrices[parent].inverted() @ world if parent else world.copy()


def rotation(matrix):
    q = matrix.to_quaternion().normalized()
    return [q.x, q.y, q.z, q.w]


class Actor:
    def __init__(self, model):
        rig = load(model)
        self.raw = bytearray()
        self.data = dict(asset=dict(version='2.0', copyright='Copyright (c) 2020 Microsoft, MIT',
                                    generator='Montevideo Drive Rocketbox converter'),
                         accessors=[], bufferViews=[], nodes=[], images=[], textures=[], materials=[],
                         meshes=[dict(primitives=[])], animations=[], scenes=[], scene=0)
        self.parents = {b.name: b.parent.name if b.parent else None for b in rig.data.bones}
        self.index = {name: i for i, name in enumerate(self.parents)}
        bind = {b.name: Y_UP @ rig.matrix_world @ b.matrix_local @ METRES for b in rig.data.bones}
        for name, m in zip(self.parents, relative(bind, self.parents)):
            node = dict(name=name, translation=list(m.translation), rotation=rotation(m))
            children = [self.index[k] for k,v in self.parents.items() if v == name]
            if children:
                node['children'] = children
            self.data['nodes'].append(node)
        inverse = [np.array(m.inverted()).T.flatten() for m in bind.values()]
        self.data['skins'] = [dict(joints=list(self.index.values()), skeleton=0,
                                   inverseBindMatrices=self.stream(inverse, 'MAT4'))]
        self.data['nodes'].append(dict(name='Civilian', mesh=0, skin=0))
        self.data['scenes'].append(dict(nodes=[0,len(self.parents)]))
        self.geometry(next(o for o in bpy.data.objects if o.type == 'MESH'))

    def add(self, blob):
        self.raw.extend(bytes(-len(self.raw) % 4))
        views = self.data['bufferViews']
        views.append(dict(buffer=0, byteOffset=len(self.raw), byteLength=len(blob)))
        self.raw.extend(blob)
        return len(views)-1

    def stream(self, values, kind, dtype='<f4', bounds=False):
        a = np.asarray(values, dtype)
        if not np.isfinite(a).all():
            raise ValueError('Non-finite attribute')
        entry = dict(bufferView=self.add(a.tobytes()), count=len(a), type=kind,
                     componentType={'<f4':5126, '<u2':5123, 'u1':5121}[dtype])
        if bounds:
            entry.update(min=a.min(0).reshape(-1).tolist(), max=a.max(0).reshape(-1).tolist())
        self.data['accessors'].append(entry)
        return len(self.data['accessors'])-1

    def geometry(self, obj):
        transform = Y_UP @ obj.matrix_world
        normal = transform.to_3x3().inverted().transposed()
        mesh = obj.data
        mesh.calc_loop_triangles()
        tex = mesh.uv_layers.active.data
        for mat, slot in enumerate(mesh.materials):
            points, normals, coords, joints, weights, ids, indices = [], [], [], [], [], {}, []
            for tri in mesh.loop_triangles:
                if tri.material_index != mat:
                    continue
                for i in tri.loops:
                    v = mesh.vertices[mesh.loops[i].vertex_index]
                    n = mesh.corner_normals[i].vector
                    u, t = tex[i].uv
                    key = (v.index, u, t, *n)
                    if key not in ids:
                        ids[key] = len(points)
                        points.append(list(transform @ v.co))
                        normals.append(list((normal @ n).normalized()))
                        coords.append((u,1-t))
                        influences = [(self.index[obj.vertex_groups[g.group].name],g.weight)
                                      for g in v.groups if g.weight > 0]
                        if not 1 <= len(influences) <= 4:
                            raise ValueError((v.index, influences))
                        total = sum(w for _,w in influences)
                        influences.extend([(0,0)]*(4-len(influences)))
                        joints.append([j for j,_ in influences])
                        weights.append([w/total for _,w in influences])
                    indices.append(ids[key])
            attrs = dict(POSITION=self.stream(points,'VEC3',bounds=True), NORMAL=self.stream(normals,'VEC3'),
                         TEXCOORD_0=self.stream(coords,'VEC2'), JOINTS_0=self.stream(joints,'VEC4','u1'),
                         WEIGHTS_0=self.stream(weights,'VEC4'))
            self.data['meshes'][0]['primitives'].append(dict(attributes=attrs,material=mat,
                                                            indices=self.stream(indices,'SCALAR','<u2')))
            print(slot.name,len(points),len(indices)//3)

    def materials(self, folder, prefix):
        def texture(name, size, *options, fmt='jpg'):
            source = folder/(prefix+'_'+name+'.tga')
            raw = subprocess.check_output(['convert',str(source),'-resize',str(size)+'x',*options,
                                           '-strip','-sampling-factor','4:4:4','-quality','92',fmt+':-'])
            i = len(self.data['images'])
            self.data['images'].append(dict(name=name, bufferView=self.add(raw),
                                            mimeType='image/png' if fmt=='png' else 'image/jpeg'))
            self.data['textures'].append(dict(source=i))
            return dict(index=i)
        for part in ['body','head']:
            # Convert grayscale specular strength into dielectric roughness.
            # The FBX maps use a DirectX tangent basis.
            rough = texture(part+'_specular',512,'-colorspace','Gray','-negate','-level','65%,108%')
            base = texture(part+'_color', 1536 if part=='body' else 1024)
            bump = texture(part+'_normal',1024,'-channel','G','-negate','+channel')
            self.data['materials'].append(dict(name=part,normalTexture=bump,
                pbrMetallicRoughness=dict(baseColorTexture=base, metallicFactor=0, metallicRoughnessTexture=rough)))
        self.data['materials'].append(dict(name='hair', alphaMode='MASK', alphaCutoff=.38, doubleSided=True,
            pbrMetallicRoughness=dict(baseColorTexture=texture('opacity_color',512,fmt='png'),metallicFactor=0)))

    def motion(self, name, path):
        rig = load(path)
        scene = bpy.context.scene
        start,end = map(int,rig.animation_data.action.frame_range)
        frames = list(range(start,end+1))
        tracks = [[] for _ in self.parents]
        for f in frames:
            scene.frame_set(f)
            world = {k: Y_UP @ rig.matrix_world @ rig.pose.bones[k].matrix @ METRES for k in self.parents}
            # GE owns translation. Subtract the extracted travel but retain
            # pelvic sway, foot lift and the actual change in facing on turns.
            delta = Y_UP @ bpy.data.objects['MotionExtractionHelper'].matrix_world.translation
            for i,m in enumerate(relative(world,self.parents)):
                if i == 0:
                    m.translation -= delta
                tracks[i].append(m)
        times = self.stream([(f-start)/scene.render.fps for f in frames],'SCALAR',bounds=True)
        action = dict(name=name,samplers=[],channels=[])
        for i,track in enumerate(tracks):
            rotations = np.array([rotation(m) for m in track])
            for j in range(1,len(track)):
                if rotations[j].dot(rotations[j-1]) < 0:
                    rotations[j] *= -1
            for prop, values, kind in [('rotation',rotations,'VEC4'),
                                       ('translation',np.array([list(m.translation) for m in track]),'VEC3')]:
                if np.abs(values-self.data['nodes'][i][prop]).max()<.00001:
                    continue
                action['channels'].append(dict(sampler=len(action['samplers']),target=dict(node=i,path=prop)))
                action['samplers'].append(dict(input=times,output=self.stream(values,kind)))
        self.data['animations'].append(action)
        print(name,len(frames),len(action['channels']),list(delta))

    def save(self, filename):
        self.raw.extend(bytes(-len(self.raw)%4))
        self.data['buffers'] = [dict(byteLength=len(self.raw))]
        header = json.dumps(self.data,separators=(',',':')).encode()
        header += b' '*(-len(header)%4)
        prefix = struct.pack('<4sIIII',b'glTF',2,28+len(header)+len(self.raw),len(header),0x4e4f534a)
        (OUT/filename).write_bytes(prefix+header+struct.pack('<II',len(self.raw),0x004e4942)+self.raw)


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--')+1:]
    folder = Path(args[0]).resolve()
    model, prefix, output = MODELS[args[1] if len(args)>1 else 'commuter']
    clips = {label: prefix[0]+file[1:] for label,file in CLIPS.items()}
    check(folder, [model, *clips.values(), *(k for k in SOURCES if k.startswith(prefix))])
    actor = Actor(folder/model)
    actor.materials(folder, prefix)
    for label, file in clips.items():
        actor.motion(label,folder/file)
    actor.save(output)
