"""Bake the licensed CarConcept mesh into the GT rig. Requires NumPy."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import struct

import numpy as np

SOURCE = 'c272098089d78c5cd9fd9f24ff50ee8acf8d932c55f2d55fc10adb6c8998966b'
# Material IDs in the pinned file. Store linear RGB for the trim and cabin.
SURFACES = {
    1: ('glass', 0xc4d4dd), 10: ('roof', 0x343d4c), 11: ('paint', 0xffffff),
    12: ('trim', 0xcc6728), 13: ('rear', 0xe4190e), 14: ('front', 0xf7ffff),
    15: ('chrome', 0xa5b7c6), 16: ('alloy', 0xb22417), 17: ('alloy', 0x696764),
    18: ('tyre', 0x252527), 19: ('tyre', 0x18191a), 20: ('alloy', 0x43464b),
    21: ('alloy', 0xa9aeb0), 6: ('trim', 0x916243), 5: ('trim', 0x625a52),
}


def rear_finish(groups):
    # Add a curved light bar, black surround and reverse inserts below
    # the small high-mounted stop lights. Cross sections follow the hatch.
    profile = [1.865, 1.864, 1.862, 1.856, 1.849, 1.834, 1.814, 1.783, 1.744]

    def band(key, color, start, end, bottom, top, depth):
        points = []
        faces = []
        for i, z in enumerate(np.linspace(start, end, 25)):
            for height in [bottom, top]:
                x = -np.interp(abs(z)*10, np.arange(9), profile)
                points.append([x + (height-.60)*(.34+.42*z*z) - depth,
                               height+.051*z*z, z])
            j = 2*i
            if i:
                faces.extend([j-2, j, j-1, j-1, j, j+1])
        xyz = np.array(points)
        normals = np.cross(np.repeat(np.gradient(xyz[::2], axis=0), 2, axis=0),
                           np.repeat(xyz[1::2]-xyz[::2], 2, axis=0))
        normals /= np.linalg.norm(normals, axis=1, keepdims=True)
        groups[key].append((xyz, normals, np.broadcast_to(color, xyz.shape), np.array(faces)[:, None]))

    band('trim', [3, 4, 6], -.765, .765, .535, .643, .027)
    band('rear', [184, 2, 1], -.736, .736, .606, .62, .031)
    for side in [-1, 1]:
        a, b = sorted([side*.441, side*.727])
        band('rear', [245, 3, 1], a, b, .562, .59, .033)
        a, b = sorted([side*.328, side*.405])
        band('chrome', [163, 163, 156], a, b, .561, .587, .033)


def bake(source):
    if hashlib.sha256(source).hexdigest() != SOURCE:
        raise ValueError('Expected CarConcept.glb listed in public/models/CREDITS.md')
    length = struct.unpack_from('<I', source, 12)[0]
    model = json.loads(source[20:20+length])
    groups = {}

    def array(index):
        item = model['accessors'][index]
        view = model['bufferViews'][item['bufferView']]
        offset = 28 + length + view.get('byteOffset', 0) + item.get('byteOffset', 0)
        width = 3 if item['type'] == 'VEC3' else 1
        dtype = {5126: '<f4', 5123: '<u2', 5125: '<u4', 5121: 'u1'}[item['componentType']]
        return np.ndarray((item['count'], width), dtype, source, offset,
                          strides=(view.get('byteStride', width*np.dtype(dtype).itemsize), np.dtype(dtype).itemsize))

    def visit(index, parent):
        # Strip logos, posed wheels, hidden engine parts and 24k wiper triangles.
        if index in (3, 5, 23, 32, 80, 85, 90, 95, 100):
            return
        node = model['nodes'][index]
        matrix = np.array(node.get('matrix', np.eye(4)), dtype=float).reshape(4, 4).T
        if 'translation' in node:
            assert node['rotation'][:3] == [0, 0, 0] and node['scale'] == [1, 1, 1]
            matrix[:3, 3] = node['translation']
        transform = parent @ matrix
        if 'mesh' in node:
            for part in model['meshes'][node['mesh']]['primitives']:
                key, tint = SURFACES.get(part['material'], ('trim', 0x29282a))
                xyz = array(part['attributes']['POSITION']) @ transform[:3, :3].T + transform[:3, 3]
                normal = array(part['attributes']['NORMAL']) @ np.linalg.inv(transform[:3, :3])
                normal /= np.maximum(1e-8, np.linalg.norm(normal, axis=1, keepdims=True))
                color = np.array([(tint >> i) & 255 for i in (16, 8, 0)])
                rgb = np.broadcast_to(np.maximum(1, np.round((color / 255)**2.2 * 255)), xyz.shape)
                indices = array(part['indices']).astype(np.uint32)
                groups.setdefault(key, []).append((xyz, normal, rgb, indices))
        for child in node.get('children', []):
            visit(child, transform)

    # The root maps the original Z-up model into glTF. Align its two axle
    # centres with +/-1.3 m on the game's X axis and fit the sedan track.
    body = np.array([[0, 0, 2.6/2.8, -0.08], [0, .86, 0, -.02], [-.76, 0, 0, 0], [0, 0, 0, 1]])
    visit(0, body)
    for child in model['nodes'][80]['children']:
        visit(child, np.array([[0, -.81, 0, 0], [0, 0, .81, 0], [-.81, 0, 0, 0], [0, 0, 0, 1]]))
    rear_finish(groups)
    return groups


def export(groups, credit='Darmstadt Graphics Group GmbH, 2024. CC BY 4.0'):
    data = bytearray()
    doc = dict(asset={'version': '2.0', 'copyright': credit},
               nodes=[], meshes=[], accessors=[], bufferViews=[], scene=0, scenes=[{'nodes': list(range(len(groups)))}])

    def add(a, dtype, component):
        data.extend(bytes(-len(data) % 4))
        if component == 5121:
            # glTF vertex attributes must start at a four-byte boundary.
            a = np.column_stack([a, np.full(len(a), 255)])
        chunk = a.astype(dtype).tobytes()
        n = len(doc['bufferViews'])
        doc['bufferViews'].append(dict(buffer=0, byteOffset=len(data), byteLength=len(chunk)))
        data.extend(chunk)
        accessor = dict(bufferView=n, componentType=component, count=len(a), type={1: 'SCALAR', 3: 'VEC3', 4: 'VEC4'}[a.shape[1]])
        if component == 5126:
            accessor.update(min=a.min(axis=0).tolist(), max=a.max(axis=0).tolist())
        if component == 5121:
            accessor['normalized'] = True
        doc['accessors'].append(accessor)
        return n

    for key, parts in groups.items():
        offsets = np.cumsum([0]+[len(p[0]) for p in parts[:-1]])
        indices = np.vstack([p[3]+int(offset) for p, offset in zip(parts, offsets)])
        xyz, normals, colors = [np.vstack(values) for values in list(zip(*parts))[:3]]
        attrs = dict(POSITION=add(xyz, '<f4', 5126), NORMAL=add(normals, '<f4', 5126),
                     COLOR_0=add(colors, 'u1', 5121))
        doc['nodes'].append(dict(name=key, mesh=len(doc['meshes'])))
        faces = add(indices, '<u2', 5123) if len(xyz)<65536 else add(indices, '<u4', 5125)
        doc['meshes'].append(dict(primitives=[dict(attributes=attrs, indices=faces)]))
    data.extend(bytes(-len(data)%4))
    doc['buffers'] = [dict(byteLength=len(data))]
    header = json.dumps(doc, separators=(',', ':')).encode()
    header += b' ' * (-len(header)%4)
    return (struct.pack('<4sIII4s', b'glTF', 2, 28+len(header)+len(data), len(header), b'JSON')
            + header + struct.pack('<I4s', len(data), b'BIN\0') + data)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    args.output.write_bytes(gzip.compress(export(bake(args.source.read_bytes())), mtime=0))
