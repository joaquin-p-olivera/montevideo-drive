"""Bake the licensed Minnetonka foliage into the pinned Poly Haven derivative."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import struct

import numpy as np
from PIL import Image

DIGESTS = {
    'rivera.glb': '9712b29681b73850d199e067c724df1cd7c066b9371882accb72db0f6e2e00e1',
    'render-1.jpg': '234a7f6e7ca0e8c3fefb1bf648331d7d1880f439f482fcf0950049e158ed3927',
    'render-2.jpg': '16c51284eeacea4d1e057314ac34f3b3589cd7ed1f44c8f3cc2577c7386b0030',
    'render-3.jpg': '0afde4cf4e1e2f4bb551df41cc7f81028a07fcb842b72cf70eb6d380c8a17024',
}


def coverage(screen, x, y):
    r, g, b = screen[np.clip(y.astype(int), 0, 999), np.clip(x.astype(int), 0, 999)].T
    foliage = (g > 22) & (g > b * 1.22) & (g > r * .88)
    return foliage & (y < 798) & (y > 0) & (x >= 0) & (x < 1000)


def atlas_bytes(base, close):
    atlas = Image.new('RGBA', (1024, 512))
    atlas.paste(Image.open(io.BytesIO(base)), (0, 0))
    yy, xx = np.mgrid[-1:1:256j, -1:1:256j]
    for i, (left, top) in enumerate([(95, 15), (455, 15), (5, 420), (545, 445)]):
        tile = close.crop((left, top, left + 405, top + 405)).resize((256, 256))
        r, g, b = np.asarray(tile, float).transpose(2, 0, 1)
        # Break up the outline with leaf luminance, rejecting the black backdrop.
        mask = np.clip(6 * (1 - xx**2 - yy**2 + (g - 129) / 510), 0, 1)
        mask *= np.clip((g - 57) / 43, 0, 1) * np.clip((g - b) / 24, 0, 1)
        rgba = np.dstack([r * .53, g * .64, b * .60 + 12, mask * 255])
        atlas.paste(Image.fromarray(rgba.astype('u1')), (512 + 256 * (i % 2), 256 * (i // 2)))
    stream = io.BytesIO()
    atlas.save(stream, 'PNG', optimize=True)
    return stream.getvalue()


def prepare(folder, output):
    inputs = {}
    for name, expected in DIGESTS.items():
        payload = (folder / name).read_bytes()
        if hashlib.sha256(payload).hexdigest() != expected:
            raise ValueError(f'Unexpected source file {name}')
        inputs[name] = payload

    raw = inputs['rivera.glb']
    offset = struct.unpack_from('<I', raw, 12)[0] + 28
    doc = json.loads(raw[20:offset - 8])
    data = bytearray(raw[offset:])

    def field(index):
        view = doc['bufferViews'][doc['accessors'][index]['bufferView']]
        values = np.frombuffer(data, dtype='<f4', count=view['byteLength'] // 4, offset=view['byteOffset'])
        return values.reshape(6400, 6, -1)

    def photo(i):
        return Image.open(io.BytesIO(inputs[f'render-{i}.jpg']))

    # Approximate two projections around the stem. Only change the density
    # where both views contain foliage, keeping the original attachment sites.
    positions, uv = field(8), field(10)
    centers = positions.mean(axis=1)
    x, y, z = centers.T
    first = coverage(np.asarray(photo(1), float), 535 + 37*x, 953 - 47*y + 14*z)
    second = coverage(np.asarray(photo(2), float), 528 + 37*(.93*x + .37*z), 947 - 47*y + 14*(.93*z - .37*x))
    rng = np.random.default_rng(812)
    selected = np.flatnonzero(first & second & (rng.random(len(positions)) < .56))
    groups = rng.integers(0, 4, len(selected))
    uv[:, :, 0] = .499 * uv[:, :, 0] + .0005
    uv[selected, :, 0] = .502 + .25 * (groups % 2)[:, None] + .49 * uv[selected, :, 0]
    uv[selected, :, 1] = .004 + .5 * (groups // 2)[:, None] + .492 * uv[selected, :, 1]
    pivots = centers[selected, None, :]
    positions[selected] = pivots + 1.12 * (positions[selected] - pivots)
    doc['accessors'][8].update(min=positions.min((0, 1)).tolist(), max=positions.max((0, 1)).tolist())

    view = doc['bufferViews'][doc['images'][6]['bufferView']]
    start = view['byteOffset']
    stop = start + view['byteLength']
    atlas = atlas_bytes(data[start:stop], photo(3))
    updated = data[:start] + atlas + bytes(-len(atlas) % 4) + data[(stop + 3) // 4 * 4:]
    view['byteLength'] = len(atlas)
    for other in doc['bufferViews']:
        if other['byteOffset'] > start:
            other['byteOffset'] += len(updated) - len(data)
    doc['buffers'][0]['byteLength'] = len(updated)
    doc['asset']['copyright'] = (
        'Poly Haven CC0. Foliage adapted from Single Tree Photogrammetry Dataset, Matthew Guertin, 2020. '
        'CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ https://github.com/Matt1Up/tree-photogrammetry-dataset'
    )
    meta = json.dumps(doc, separators=(',', ':')).encode()
    meta += b' ' * (-len(meta) % 4)
    header = struct.pack('<4sIII4s', b'glTF', 2, len(meta) + len(updated) + 28, len(meta), b'JSON')
    output.write_bytes(header + meta + struct.pack('<I4s', len(updated), b'BIN\0') + updated)
    print(f'Adapted {len(selected)} of {len(positions)} sprays')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inputs', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    prepare(args.inputs, args.output)
