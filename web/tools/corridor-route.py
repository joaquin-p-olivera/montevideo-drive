"""Fit the S16 centreline to the local, real 'road' meshes, offline.

Requires NumPy, SciPy and Pillow. From web/ run:
    python3 tools/corridor-route.py --check
    python3 tools/corridor-route.py --world /path/to/unpacked/world
Only the 16 cells from x-28_y0 to x-21_y1 are needed. The hand-picked
itinerary chooses the turns. It does not assert legal travel directions.
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import struct

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

PACKAGE = Path(__file__).resolve().parents[1] / 'public' / 'corredor'
ORIGIN = np.array([572832, 6140000])  # southwest, EPSG:5382
SCALE = 3  # pixels / m
# Survey itinerary in metres east and south from the northwest corner.
# Vertices mark street choices, not the final navigation geometry.
WAYPOINTS = [
    [1994,326], [1880,275], [1700,197], [1587,147], [1529,146], [1420,141],
    [1362,135], [1257,175], [1200,196], [938,287], [870,295], [813,315],
    [646,479], [608,371], [510,399], [462,306], [337,173], [327,166],
    [319,167], [309,172], [299,175], [171,99],
]


def road_triangles(blob, tile):
    """Read the exporter’s packed FLOAT positions and UNSIGNED_INT indices."""
    end = 20 + struct.unpack_from('<I', blob, 12)[0]
    doc = json.loads(blob[20:end])
    mesh = next(n['mesh'] for n in doc['nodes'] if n['name'] == 'road')
    primitive, = doc['meshes'][mesh]['primitives']

    def triples(index, component, dtype):
        acc = doc['accessors'][index]
        view = doc['bufferViews'][acc['bufferView']]
        if acc['componentType'] != component or 'byteStride' in view:
            raise ValueError(f"Unexpected GLB layout in {tile['id']}")
        start = end + 8 + view.get('byteOffset', 0) + acc.get('byteOffset', 0)
        count = acc['count'] * (3 if acc['type'] == 'VEC3' else 1)
        return np.frombuffer(blob, dtype=dtype, offset=start, count=count).reshape(-1, 3)

    positions = triples(primitive['attributes']['POSITION'], 5126, '<f4')
    indices = triples(primitive['indices'], 5125, '<u4')
    flat = positions[:, [0, 2]] * [1, -1] + tile['origin'][:2] - ORIGIN
    return np.rint(flat[indices] * SCALE).astype('i')


def road_mask(world):
    manifest = json.loads((world / 'world.json').read_text())
    if manifest['grid']['crs'] != 'EPSG:5382' or manifest['grid']['tileSizeMeters'] != 256:
        raise ValueError('Unexpected regional grid')
    tiles = {t['id']: t for t in manifest['tiles']}
    # Draw into one common frame. Adjacent cells share their boundary pixels.
    image = Image.new('L', (2048*SCALE, 512*SCALE))
    draw = ImageDraw.Draw(image)
    for x in range(-28, -20):
        for y in (0, 1):
            tile = tiles[f'x{x}_y{y}']
            asset = tile['assets']['streets']
            path = world / 'assets' / (asset['sha256'] + '.glb')
            if manifest.get('compression') == 'gzip':
                blob = gzip.decompress(path.with_suffix('.glb.gz').read_bytes())
            else:
                blob = path.read_bytes()
            if hashlib.sha256(blob).hexdigest() != asset['sha256']:
                raise ValueError(f"Damaged streets in {tile['id']}")
            for tri in road_triangles(blob, tile):
                draw.polygon(tri.ravel().tolist(), fill=255)
    return np.asarray(image, dtype=bool)


def sample(points, spacing):
    arc = np.cumsum(np.r_[0, np.linalg.norm(np.diff(points, axis=0), axis=1)])
    stations = np.linspace(0, arc[-1], int(arc[-1] / spacing) + 1)
    return np.array([np.interp(stations, arc, a) for a in points.T]).T


def right(points):
    dr = np.gradient(points, axis=0)
    return dr[:, [1, 0]] * [1, -1] / np.linalg.norm(dr, axis=1)[:, None]


def fit(mask):
    hints = np.array(WAYPOINTS, dtype=float)
    hints[:, 1] = 512 - hints[:, 1]
    pts = sample(hints, 1)
    normal = right(ndimage.gaussian_filter1d(pts, sigma=2, mode='nearest', axis=0))
    # Scan each cross section at 25 cm. Use its midpoint except where an
    # unbounded or asymmetric junction would pull the axis into another road.
    offsets = np.arange(-15, 15, .25)
    xy = np.rint((pts[:, None, :] + normal[:, None, :] * offsets[:, None]) * SCALE).astype(int)
    road = mask[xy[:, :, 1], xy[:, :, 0]]
    mid = len(offsets) // 2
    if not road[:, mid].all():
        raise ValueError('The surveyed chain no longer lies on the road')
    a = offsets[mid + np.argmin(road[:, mid:], axis=1)]
    b = offsets[mid - np.argmin(road[:, mid::-1], axis=1)]
    shift = (a + b) * .5
    shift[(np.minimum(a, -b) == 0) | (np.abs(shift) > 3.5)] = 0
    centred = pts + normal * shift[:, None]

    # Round the three broad bends and the tighter western S-turn with
    # continuous Gaussian windows adapted to their measured clearances.
    sigma = np.full(len(pts), 4.)
    for centre, radius, extra in [([312,342], 40, 1.5), ([646,33], 29, 12),
                                  ([608,141], 27, 5), ([510,113], 27, 6)]:
        sigma += extra * np.exp(-.5 * (np.linalg.norm(pts - centre, axis=1) / radius)**2)
    smooth = np.empty_like(centred)
    for i, width in enumerate(sigma):
        span = slice(max(0, i-65), min(len(pts), i+66))
        weights = np.exp(-.5 * ((np.arange(span.start, span.stop) - i) / width)**2)
        smooth[i] = np.average(centred[span], axis=0, weights=weights)

    local = np.round(sample(smooth, 1.4), 3)
    dense = sample(local, .25)
    # A fast raster guard. The game also checks the actual GLB triangle
    # elevations, independent of this raster, in corridor-ground.test.mjs.
    clearance = ndimage.distance_transform_edt(mask) / SCALE
    for lane in (-1.4, 1.4):
        pixels = (dense + lane * right(dense))[:, ::-1] * SCALE
        free = ndimage.map_coordinates(clearance, pixels.T, order=1)
        if free.min() < 1.35:
            raise ValueError(f'Insufficient margin on lane {lane} at {dense[free.argmin()]}')
    points = local + ORIGIN
    length = np.linalg.norm(np.diff(points, axis=0), axis=1).sum()
    cells = ((points - [580000,6140000]) // 256).astype(int)
    tiles = list(dict.fromkeys(f'x{x}_y{y}' for x, y in cells))
    return dict(points=points.tolist(), length=round(float(length), 3), tiles=tiles)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--world', type=Path, default=PACKAGE)
    parser.add_argument('--output', type=Path, default=PACKAGE / 'route.json')
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    route = fit(road_mask(args.world))
    if args.check:
        if route != json.loads(args.output.read_text()):
            parser.error(f'{args.output} differs from the road fit')
    else:
        args.output.write_text(json.dumps(route, separators=(',', ':')) + '\n')
    print(f"{route['length']} m, {len(route['points'])} points, {len(route['tiles'])} sectors")
