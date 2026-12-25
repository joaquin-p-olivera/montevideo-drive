"""Build the two Rivera elevations with Blender 4.3, from the web directory.

The Blender axes are east, north, up. glTF conversion maps them to the
right-handed Babylon frame. Dimensions are in metres. Keep the survey
envelope intact so the city mesh can take over at the far distance.
"""

from collections import defaultdict
from math import cos, pi, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as np

DEST = Path('public/models/buceo/rivera').resolve()
FLOOR = 2.9
faces = defaultdict(list)
units = [(0, 0), (1, 0), (1, 1), (0, 1)]


class Elevation:
    """Local x follows the wall. Positive depth faces the street."""

    def __init__(self, site, start, end, base):
        self.site = site
        self.anchor = Vector((start[0] + 116, start[1] - 188, base - 15))
        along = Vector((end[0] - start[0], end[1] - start[1], 0))
        self.length = along.length
        self.u = along.normalized()
        self.d = Vector((self.u.y, -self.u.x, 0))

    def point(self, x, z, depth):
        return self.anchor + self.u * x + self.d * depth + Vector((0, 0, z))

    def quad(self, mat, color, corners, fine=False, photo=False):
        points = [self.point(*p) for p in corners]
        width, height = [(points[i] - points[0]).length for i in (1, 3)]
        if min(width, height) < 0.0001:
            raise ValueError(corners)
        # Phase the scans by survey position rather than starting every
        # slab at the same texel. One full plaster repeat spans two metres.
        x, z, d = corners[0]
        uv = units if photo else [((x + d + s * width) / 2, (z + t * height) / 2) for s, t in units]
        key = self.site + ('-fine' if fine else '-shell'), mat
        faces[key].append((points, color, uv, width, height))

    def box(self, mat, tone, l, r, b, t, back, front, fine=False):
        if not (r > l and t > b and front > back):
            raise ValueError((mat, l, r, b, t, back, front))
        p = [
            (l, b, front),
            (r, b, front),
            (r, t, front),
            (l, t, front),
            (l, b, back),
            (r, b, back),
            (r, t, back),
            (l, t, back),
        ]
        for ids in [
            (0, 1, 2, 3),
            (5, 4, 7, 6),
            (4, 0, 3, 7),
            (1, 5, 6, 2),
            (3, 2, 6, 7),
            (4, 5, 1, 0),
        ]:
            self.quad(mat, tone, [p[i] for i in ids], fine)

    def pane(self, mat, tone, l, r, b, t, d):
        self.quad(mat, tone, [(l, b, d), (r, b, d), (r, t, d), (l, t, d)], photo=True)


def casement(e, l, r, b, t, d, seed, timber=False):
    """A recessed track, photographic backing, folded curtains and two leaves."""
    mid = (l + r) * 0.5
    alloy = (0.19, 0.108, 0.064) if timber else (0.31, 0.34, 0.33)
    e.pane('room', (0.86, 0.85, 0.81), l, r, b, t, d)
    for x in (l + 0.029, mid, r - 0.029):
        e.box('alloy', alloy, x - 0.029, x + 0.029, b, t, d + 0.03, d + 0.145)
    for y in (b + 0.033, t - 0.033):
        e.box('alloy', alloy, l, r, y - 0.033, y + 0.033, d + 0.03, d + 0.145)
    e.box('alloy', alloy, l, r, t - 0.43, t - 0.394, d + 0.065, d + 0.148, True)
    if seed % 5 != 1:
        fabric = [(0.58, 0.49, 0.34), (0.37, 0.40, 0.37), (0.78, 0.72, 0.59), (0.35, 0.25, 0.19)][
            seed % 4
        ]
        # Two asymmetric gathered panels retain real depth at grazing angles.
        for side, amount in [(1, 0.11 + 0.048 * (seed % 4)), (-1, 0.12 + 0.05 * ((seed * 3) % 7))]:
            x0 = l if side == 1 else r - amount * (r - l)
            for j in range(8):
                x = x0 + amount * (r - l) * j / 8
                xx = x + amount * (r - l) / 8
                a, c = d + 0.018 + 0.03 * (j % 2), d + 0.048 - 0.03 * (j % 2)
                e.quad(
                    'linen',
                    fabric,
                    [(x, b + 0.12, a), (xx, b + 0.12, c), (xx, t - 0.085, c), (x, t - 0.085, a)],
                    True,
                )
    for a, c in [(l + 0.053, mid - 0.023), (mid + 0.023, r - 0.053)]:
        e.pane('glass', (0.22, 0.30, 0.34), a, c, b + 0.063, t - 0.063, d + 0.092)
    if seed % 4 == 1:
        for i in range(6 + (seed % 3) * 6):
            z = t - 0.085 - i * 0.061
            e.quad(
                'alloy',
                (0.47, 0.43, 0.36),
                [
                    (l, z - 0.045, d + 0.074),
                    (r, z - 0.045, d + 0.074),
                    (r, z, d + 0.039),
                    (l, z, d + 0.039),
                ],
                True,
            )


def diamantis():
    # Two street-facing chords of municipal building 725. Repeat a four
    # storey section vertically on the original 2.9 m floor grid.
    corner = (-97.17, 225.17)
    for side, (start, end, bays) in enumerate(
        [(corner, (-87.41, 230.57), 3), ((-101.08, 232.86), corner, 2)]
    ):
        e = Elevation('diamantis', start, end, 23.2)
        w = e.length
        for k in range(4):
            y = k * FLOOR
            ivory = (0.84, 0.78, 0.66)
            e.box('stone', ivory, -0.035, w + 0.035, y - 0.215, y + 0.055, -0.03, 1.49)
            e.box('stone', (0.64, 0.57, 0.45), -0.035, w + 0.035, y - 0.24, y - 0.194, 1.37, 1.506)
            e.box('alloy', (0.19, 0.18, 0.15), 0, w, y + 0.055, y + 0.125, 1.37, 1.468)
            e.box('alloy', (0.41, 0.43, 0.40), 0, w, y + 1.035, y + 1.088, 1.38, 1.47)
            for x in (0, w):
                e.box('stone', ivory, x - 0.07, x + 0.07, y + 0.054, y + 2.69, -0.01, 1.37)
            for j in range(bays):
                l, r = j * w / bays, (j + 1) * w / bays
                if j:
                    e.box('stone', ivory, l - 0.13, l + 0.13, y + 0.05, y + 2.69, -0.01, 0.70)
                e.box('stucco', (0.76, 0.70, 0.59), l, r, y + 2.34, y + 2.69, 0, 0.46)
                e.box('stone', (0.36, 0.34, 0.29), l, r, y + 0.05, y + 0.19, 0, 0.42)
                casement(e, l + 0.07, r - 0.07, y + 0.18, y + 2.38, 0.211, k * 3 + j + side * 7)
                if j and (j + k) % 2:
                    e.box(
                        'alloy',
                        (0.2, 0.21, 0.20),
                        l - 0.024,
                        l + 0.024,
                        y + 0.07,
                        y + 2.67,
                        0.69,
                        1.39,
                        True,
                    )
                for i in range(3):
                    x = l + i * (r - l) / 3
                    e.pane(
                        'rail',
                        (0.24, 0.39, 0.43),
                        x + 0.012,
                        x + (r - l) / 3 - 0.012,
                        y + 0.12,
                        y + 1.048,
                        1.423,
                    )
                    e.box(
                        'alloy',
                        (0.26, 0.30, 0.30),
                        x - 0.013,
                        x + 0.013,
                        y + 0.094,
                        y + 1.05,
                        1.38,
                        1.45,
                        True,
                    )


def mural():
    # The lower mural, grade and parapet stay with solano.js.
    # Existing grilles project 13.5 cm. Build the reveal in front of them.
    e = Elevation('mural', (-112.794762, 174.649643), (-124.875907, 165.758865), 15.7021)
    cream = (0.88, 0.77, 0.59)
    last = 0
    for j, x in enumerate([1.9, 5.5, 9.1, 12.7]):
        l, r = x - 1.21, x + 1.21
        e.box('stucco', cream, last, l, 3, 6.02, -0.02, 0.35)
        e.box('stucco', cream, l, r, 3, 3.33, -0.02, 0.35)
        e.box('stucco', cream, l, r, 5.66, 6.02, -0.02, 0.35)
        casement(e, l, r, 3.32, 5.68, 0.143, j + 2, True)
        for a in [l, r]:
            e.box('brick', (0.60, 0.47, 0.39), a - 0.079, a + 0.079, 3.28, 5.82, 0.34, 0.421)
        e.box('stone', (0.78, 0.69, 0.52), l - 0.13, r + 0.13, 5.66, 5.81, 0.34, 0.462)
        e.box('stone', (0.57, 0.52, 0.42), l - 0.10, r + 0.10, 3.235, 3.34, 0.19, 0.58)
        # Shallow wrought-iron guards retain the four original openings.
        for k in range(18):
            u = l + 0.025 + (r - l - 0.05) * k / 17
            e.box(
                'alloy', (0.06, 0.052, 0.044), u - 0.009, u + 0.009, 3.34, 4.17, 0.504, 0.525, True
            )
        for z in [3.42, 4.03, 4.16]:
            e.box('alloy', (0.069, 0.059, 0.047), l, r, z, z + 0.037, 0.49, 0.54)
        last = r
    e.box('stucco', cream, last, e.length, 3, 6.02, -0.02, 0.35)
    for b, t, d in [
        (2.92, 3.03, 0.407),
        (5.98, 6.08, 0.439),
        (6.08, 6.33, 0.37),
        (6.33, 6.425, 0.51),
    ]:
        e.box('stone', cream, 0, e.length, b, t, -0.025, d)


def returns():
    # The street photograph shows a continuous parapet around the exposed
    # corner. Connect the two non-orthogonal deck edges with a chamfer.
    x, y = -97.17, 225.17
    west = (x - 1.49 * 0.891, y - 1.49 * 0.453)
    south = (x + 1.49 * 0.484, y - 1.49 * 0.875)
    e = Elevation('diamantis', west, south, 23.2)
    w = e.length
    ivory = (0.84, 0.78, 0.66)
    for k in range(4):
        y = k * FLOOR
        e.box('stone', ivory, 0, w, y - 0.215, y + 0.055, -0.12, 0.001)
        # Taper the deck back to the pier, leaving the two side decks clear.
        for z, top in [(y + 0.055, True), (y - 0.215, False)]:
            points = [(0, z, -0.12), (w, z, -0.12), (0.52 * w, z, -1.03), (0.48 * w, z, -1.03)]
            e.quad('stone', ivory, points if top else points[::-1])
        e.pane('rail', (0.24, 0.39, 0.43), 0.03, w - 0.03, y + 0.12, y + 1.048, -0.048)
        for b, t in [(0.055, 0.125), (1.035, 1.088)]:
            e.box('alloy', (0.32, 0.33, 0.30), 0, w, y + b, y + t, -0.104, -0.016)


def pediment():
    # The small gable in the October 2026 street views sits above Grido.
    # Use the shop baseline, not the neighbouring house's higher datum.
    e = Elevation('mural', (-109.8953, 176.783), (-112.794762, 174.649643), 14.95244)
    light, trim = (0.81, 0.75, 0.65), (0.24, 0.19, 0.148)
    e.box('stucco', light, 0, 3.6, 3.62, 5.95, -2.42, 0.125)
    for sign in [-1, 1]:
        a, b = sorted([1.8, 1.8 + sign * 1.85])
        z1, z2 = (5.93, 6.52) if sign < 0 else (6.52, 5.93)
        e.quad('stucco', light, [(a, 5.9, 0.129), (b, 5.9, 0.129), (b, z2, 0.129), (a, z1, 0.129)])
        for off in [0, 0.13]:
            e.quad(
                'stone',
                trim,
                [
                    (a, z1 + off, 0.32),
                    (b, z2 + off, 0.32),
                    (b, z2 + 0.125 + off, 0.32),
                    (a, z1 + 0.125 + off, 0.32),
                ],
            )
        e.quad(
            'stone',
            trim,
            [
                (a, z1 + 0.255, 0.32),
                (b, z2 + 0.255, 0.32),
                (b, z2 + 0.255, -2.42),
                (a, z1 + 0.255, -2.42),
            ],
        )
        e.quad('stone', trim, [(a, z1, -2.42), (b, z2, -2.42), (b, z2, 0.32), (a, z1, 0.32)])
    e.pane('room', (0.57, 0.54, 0.46), 1.26, 2.34, 4.36, 5.42, 0.147)
    for x in (1.2, 2.4):
        e.box('stone', trim, x - 0.074, x + 0.074, 4.28, 5.42, 0.126, 0.306)
    for j in range(22):
        a, b = pi * j / 22, pi * (j + 1) / 22

        def at(t, r, d):
            return (1.8 + r * cos(t), 5.42 + r * sin(t), d)

        e.quad(
            'stone',
            trim,
            [at(a, 0.53, 0.306), at(a, 0.68, 0.306), at(b, 0.68, 0.306), at(b, 0.53, 0.306)],
        )
        e.quad(
            'stone',
            trim,
            [at(a, 0.53, 0.15), at(a, 0.53, 0.306), at(b, 0.53, 0.306), at(b, 0.53, 0.15)],
        )
        e.quad(
            'alloy',
            (0.091, 0.112, 0.135),
            [at(a, 0.002, 0.149), at(a, 0.54, 0.149), at(b, 0.54, 0.149), at(b, 0.002, 0.149)],
        )
    e.box('alloy', trim, 1.78, 1.82, 4.36, 5.956, 0.16, 0.212)
    e.box('alloy', trim, 1.26, 2.34, 5.38, 5.43, 0.16, 0.212)
    e.box('stone', trim, 1.025, 2.575, 4.238, 4.36, 0.121, 0.373)


SIZE = 1024
SAMPLES = 32


def bake():
    """Bake open-sky irradiance and one diffuse return, without direct sun.

    Only broad surfaces get charts. The first white texel block is shared
    by small trim. Pad every chart before mip filtering. The scene BVH
    includes one more deck overhead at the four-storey repeat boundary.
    """
    verts, polygons, albedo, charts = [], [], [], []
    for (section, mat), group in faces.items():
        if mat in ('glass', 'rail'):
            continue
        for points, color, uv, width, height in group:
            offsets = [0]
            if section == 'diamantis-shell' and mat == 'stone' and points[0].z < 8.4:
                offsets.append(4 * FLOOR)
            for z in offsets:
                polygons.append(tuple(range(len(verts), len(verts) + 4)))
                verts.extend(p + Vector((0, 0, z)) for p in points)
                albedo.append(Vector(color))
            if mat in ('stone', 'stucco', 'brick') and width * height > 0.10:
                charts.append((points, width, height))
    bvh = BVHTree.FromPolygons(verts, polygons)
    atlas = np.ones((SIZE, SIZE, 4), dtype=np.float32)
    layout = {}
    # A cosine-weighted spiral keeps every texel reproducible.
    kernel = []
    for i in range(SAMPLES):
        u = (i + 0.5) / SAMPLES
        angle = i * pi * (3 - sqrt(5))
        kernel.append((sqrt(u) * cos(angle), sqrt(u) * sin(angle), sqrt(1 - u)))
    x, y, row = 0, 16, 0
    for p, w, h in sorted(charts, key=lambda entry: -entry[2]):
        m, n = max(2, round(18 * w)), max(2, round(18 * h))
        if x + m + 6 > SIZE:
            x, y, row = 0, y + row, 0
        if y + n + 6 > SIZE:
            raise ValueError('Increase lightmap capacity')
        a, b = p[1] - p[0], p[3] - p[0]
        normal = a.cross(b).normalized()
        directions = [a.normalized() * s + b.normalized() * t + normal * f for s, t, f in kernel]
        pixels = np.ones((n, m, 3), dtype=np.float32)
        for j in range(n):
            for i in range(m):
                pos = p[0] + a * ((i + 0.5) / m) + b * ((j + 0.5) / n) + normal * 0.008
                light = Vector((0, 0, 0))
                for ray in directions:
                    _, _, idx, dist = bvh.ray_cast(pos, ray, 4.8)
                    if idx is None:
                        light += Vector((1, 1, 1))
                    else:
                        light += Vector((0.14, 0.14, 0.14)) + albedo[idx] * 0.34
                # Rain streaks gather below projecting edges and at joints.
                u = pos.x * 0.78 + pos.y * 0.62
                track = sin(8.1 * u) + 0.53 * sin(23 * u) + 0.38 * sin(40.5 * u)
                streak = max(0, track - 0.43) * max(0, 1 - abs(normal.z))
                wash = min(1, 0.28 + 0.44 * ((j + 0.5) / n) + 0.44 * (1 - light.x / SAMPLES))
                pixels[j, i] = light * (max(0.52, 1 - 0.19 * streak * wash) / SAMPLES)
        atlas[y : y + n + 6, x : x + m + 6, :3] = np.pad(
            pixels, ((3, 3), (3, 3), (0, 0)), mode='edge'
        )
        layout[id(p)] = [((x + 3 + s * m) / SIZE, (y + 3 + t * n) / SIZE) for s, t in units]
        x += m + 6
        row = max(row, n + 6)
    print('Irradiance charts', len(charts), 'height', y + row)
    image = bpy.data.images.new('Rivera diffuse', width=SIZE, height=SIZE, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(atlas.ravel())
    image.filepath_raw = str(DEST / 'frontages-light.png')
    image.file_format = 'PNG'
    image.save()
    return layout


def export():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    layout = bake()
    palette = {}
    for (section, mat), group in faces.items():
        mesh = bpy.data.meshes.new(section + '-' + mat)
        mesh.from_pydata(
            [v for p, *_ in group for v in p],
            [],
            [tuple(range(4 * i, 4 * i + 4)) for i in range(len(group))],
        )
        if mat not in palette:
            palette[mat] = bpy.data.materials.new('Rivera ' + mat)
        mesh.materials.append(palette[mat])
        mesh.uv_layers.new(name='Surface')
        mesh.uv_layers.new(name='Light')
        colors = mesh.color_attributes.new(name='Tint', type='BYTE_COLOR', domain='CORNER')
        mesh.color_attributes.active_color = colors
        for i, (points, color, uv, _, _) in enumerate(group):
            chart = layout.get(id(points), [(0.005, 0.005)] * 4)
            for j in range(4):
                mesh.uv_layers[0].data[4 * i + j].uv = uv[j]
                mesh.uv_layers[1].data[4 * i + j].uv = chart[j]
                colors.data[4 * i + j].color = (*color, 1)
        obj = bpy.data.objects.new(mesh.name, mesh)
        bpy.context.collection.objects.link(obj)
    bpy.ops.export_scene.gltf(
        filepath=str(DEST / 'frontages.glb'),
        export_format='GLB',
        export_vertex_color='ACTIVE',
        export_yup=True,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )


if __name__ == '__main__':
    diamantis()
    returns()
    mural()
    pediment()
    export()
