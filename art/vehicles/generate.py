"""Build the Prado sedan family in metres. No external art inputs."""

import json
import logging
from math import sin, cos, pi, tau
from pathlib import Path
from struct import pack

import numpy as np

ROOT = Path(__file__).parent


def chunk(kind, data, pad):
    data += pad * (-len(data) % 4)
    return pack("<I", len(data)) + kind + data


class Model:
    def __init__(self, lod):
        self.lod = lod
        self.parts = {}
        self.origins = {}

    def face(self, part, color, *points):
        vertices, indices = self.parts.setdefault(part, ([], []))
        p = np.array(points)
        normal = np.cross(p[1] - p[0], p[2] - p[0])
        normal = normal / np.linalg.norm(normal)
        rgb = (np.array(bytes_to_rgb(color)) / 255.0) ** 2.2
        start = len(vertices)
        vertices.extend([*v, *normal, *rgb] for v in points)
        for i in range(2, len(points)):
            indices.extend([start, start + i - 1, start + i])

    def strip(self, part, color, a, b):
        for x, y, u, v in zip(a, a[1:], b, b[1:]):
            self.face(part, color, x, y, v, u)

    def box(self, part, color, center, size, angle=0):
        x, y, z = center
        w, h, d = (v / 2 for v in size)
        # Bevel upholstery, housings and bumper inserts in the near mesh.
        if not self.lod and min(w, h, d) > (0.035 if part == "Paint" else 0.018):
            r = min(0.04, 0.62 * min(w, h, d))
            half = np.array([w, h, d])

            def vertex(q):
                core = np.clip(q, r - half, half - r)
                a, b, c = core + (q - core) * r / np.linalg.norm(q - core)
                return (
                    x + a,
                    y + b * cos(angle) - c * sin(angle),
                    z + b * sin(angle) + c * cos(angle),
                )

            for axis in range(3):
                u, v = (axis + 1) % 3, (axis + 2) % 3
                for side in [-1, 1]:

                    def steps(i):
                        a = half[i]
                        return [-a, r - a, a - r, a]

                    grid = [
                        [
                            vertex(np.roll([side * half[axis], i, j], axis))
                            for j in steps(v)
                        ]
                        for i in steps(u)
                    ]
                    for a, b in zip(grid, grid[1:]):
                        self.strip(part, color, a, b)
            return

        def loop(t):
            return [
                (
                    x + s,
                    y + u * cos(angle) - v * sin(angle),
                    z + u * sin(angle) + v * cos(angle),
                )
                for s, v in [(-w, -d), (w, -d), (w, d), (-w, d)]
                for u in [t]
            ]

        a, b = loop(-h), loop(h)
        self.face(part, color, *a)
        self.face(part, color, *b[::-1])
        self.strip(part, color, b + b[:1], a + a[:1])

    def save(self, path):
        blob = bytearray()
        views, access, nodes, meshes, materials = [], [], [], [], []

        def buffer(data, kind):
            blob.extend(bytes(-len(blob) % 4))
            views.append(
                dict(
                    buffer=0,
                    target=34963 if kind == "SCALAR" else 34962,
                    byteOffset=len(blob),
                    byteLength=data.nbytes,
                )
            )
            blob.extend(data.tobytes())
            info = dict(
                bufferView=len(views) - 1,
                componentType=5123 if kind == "SCALAR" else 5126,
                count=len(data),
                type=kind,
            )
            if kind == "VEC3":
                assert np.isfinite(data).all()
                info.update(
                    min=data.min(axis=0).tolist(), max=data.max(axis=0).tolist()
                )
            access.append(info)
            return len(access) - 1

        for name, (verts, idx) in self.parts.items():
            assert len(verts) < 65536
            data = np.array(verts, dtype="<f4")
            if name in ("Paint", "Cabin") and self.lod < 2:
                # Share shading across matching paint stations, preserving colour boundaries.
                _, groups = np.unique(
                    data[:, [0, 1, 2, 6, 7, 8]], axis=0, return_inverse=True
                )
                groups = groups.ravel()
                normals = np.zeros((len(data), 3))
                np.add.at(normals, groups, data[:, 3:6])
                sums = normals[groups]
                norms = np.linalg.norm(sums, axis=1)
                ok = norms > 0.01
                data[ok, 3:6] = sums[ok] / norms[ok, None]
            attr = {
                key: buffer(data[:, i : i + 3], "VEC3")
                for i, key in zip((0, 3, 6), ("POSITION", "NORMAL", "COLOR_0"))
            }
            metal, rough = {
                "Paint": (0.39, 0.24),
                "Glass": (0.12, 0.12),
                "Chrome": (0.72, 0.26),
                "Lights": (0.18, 0.18),
                "Cabin": (0.01, 0.79),
            }.get(name, (0.08, 0.62))
            mat = dict(
                name=name,
                doubleSided=True,
                pbrMetallicRoughness=dict(metallicFactor=metal, roughnessFactor=rough),
            )
            if name == "Glass":
                mat["alphaMode"] = "BLEND"
                mat["pbrMetallicRoughness"]["baseColorFactor"] = [1, 1, 1, 0.51]
            materials.append(mat)
            primitive = dict(
                attributes=attr,
                indices=buffer(np.array(idx, dtype="<u2"), "SCALAR"),
                material=len(materials) - 1,
            )
            nodes.append(
                dict(
                    name=name,
                    mesh=len(meshes),
                    translation=self.origins.get(name, [0, 0, 0]),
                )
            )
            meshes.append(dict(name=name, primitives=[primitive]))
        doc = dict(
            asset=dict(
                version="2.0",
                generator="Montevideo Drive V3D",
                copyright="MIT · Montevideo Drive",
            ),
            scene=0,
            scenes=[dict(nodes=list(range(len(nodes))))],
            nodes=nodes,
            meshes=meshes,
            materials=materials,
            buffers=[dict(byteLength=len(blob))],
            bufferViews=views,
            accessors=access,
        )
        payload = chunk(
            b"JSON", json.dumps(doc, separators=(",", ":")).encode(), b" "
        ) + chunk(b"BIN\0", blob, b"\0")
        path.write_bytes(pack("<4sII", b"glTF", 2, len(payload) + 12) + payload)
        logging.info(
            "%s: %d B, %d triangles, %d primitives",
            path.name,
            path.stat().st_size,
            sum(len(i) // 3 for _, i in self.parts.values()),
            len(nodes),
        )


def bytes_to_rgb(color):
    return list(bytes.fromhex(color))


TRACK = 0.87 * (1 - 0.105 * (2.6 / 4.45) ** 10) - 0.132
BLACK = "191d22"
STEEL = "b6c1c8"
AMBER = "ffa914"


def wheels(m, lod):
    steps = [36, 20, 12][lod]
    for x in (-1.3, 1.3):
        for side in (-1, 1):
            name = ("Front" if x > 0 else "Rear") + ("Left" if side < 0 else "Right")
            m.origins[name] = [x, 0.31, side * TRACK]

            def ring(r, z):
                return [
                    (r * cos(tau * i / steps), r * sin(tau * i / steps), side * z)
                    for i in range(steps + 1)
                ]

            profile = [
                (0.19, -0.095),
                (0.29, -0.095),
                (0.31, -0.07),
                (0.31, 0.07),
                (0.294, 0.095),
                (0.255, 0.101),
                (0.219, 0.098),
                (0.218, 0.104),
                (0.197, 0.104),
                (0.19, 0.073),
                (0.01, 0.073),
            ]
            if lod == 1:
                profile = profile[1:5] + profile[6:8] + profile[-2:]
            if lod == 2:
                profile = [(0.31, -0.09), (0.31, 0.09), (0.21, 0.09), (0.01, 0.09)]
            for i, (a, b) in enumerate(zip(profile, profile[1:])):
                color = (
                    "484f55"
                    if b[0] < 0.02
                    else STEEL if a[0] <= 0.22 and a[1] > 0 else "242529"
                )
                m.strip(name, color, ring(*a), ring(*b))
            if lod < 2:
                for j in range(5):

                    def spoke(r, t, z):
                        a = tau * j / 5 + t
                        return (r * cos(a), r * sin(a), side * z)

                    for k in ([-1, 1] if lod == 0 else [1]):
                        m.face(
                            name,
                            STEEL,
                            spoke(0.036, -0.49, 0.11),
                            spoke(0.21, k * 0.21 - 0.085, 0.103),
                            spoke(0.21, k * 0.21 + 0.085, 0.103),
                            spoke(0.036, 0.49, 0.11),
                        )
                m.strip(name, "909ba4", ring(0.052, 0.112), ring(0.001, 0.112))
                if not lod:
                    m.strip(name, BLACK, ring(0.27, 0.102), ring(0.275, 0.102))


def shell(m, paint, taxi, lod):
    # Longitudinal stations. Cut the lower edge around each tyre.
    stations = [
        (-2.225, 0.3, 0.71, 0.87),
        (-2.16, 0.26, 0.78, 0.94),
        (-1.92, 0.24, 0.85, 0.96),
        (1.89, 0.24, 0.85, 0.84),
        (2.16, 0.26, 0.78, 0.79),
        (2.225, 0.31, 0.71, 0.73),
    ]
    for axle in [-1.3, 1.3]:
        n = [14, 8, 4][lod]
        for i in range(n + 1):
            t = pi * i / n
            x = axle - 0.39 * cos(t)
            stations.append(
                (
                    x,
                    0.28 + 0.423 * sin(t),
                    0.87,
                    0.96 if x < 0 else 0.93 - 0.09 * max(0, x - 1.1),
                )
            )
        for s in [-1, 1]:
            stations.append(
                (
                    axle + s * 0.402,
                    0.24,
                    0.869,
                    0.96 if axle < 0 else 0.93 - 0.09 * max(0, axle + s * 0.402 - 1.1),
                )
            )
    stations += [(-0.4, 0.22, 0.865, 0.945), (0.72, 0.22, 0.865, 0.93)]
    stations.sort()
    for side in (-1, 1):
        last = None
        for x, low, w, h in stations:
            row = [
                (x, y, side * z)
                for y, z in [
                    (low, 0.53),
                    (low, w - 0.033),
                    (low + 0.035, w - 0.009),
                    (0.747, w),
                    (0.785, w - 0.001),
                    (0.888 if h > 0.92 else h - 0.036, w - 0.019),
                    (h, w - 0.063),
                    (h + 0.023, w - 0.15),
                    (h + 0.038, 0),
                ]
            ]
            # Lower nose keeps the belt crease below the hood.
            if h < 0.92:
                row[3:6] = [
                    (x, h - d, side * (w - o))
                    for d, o in [(0.16, 0), (0.125, 0.001), (0.036, 0.019)]
                ]
            if last:
                for j in range(len(row) - 1):
                    if j == 7 and -1.04 < (x + last[0][0]) / 2 < 0.86:
                        continue
                    col = "333539" if j == 0 else paint
                    if taxi and j in (3, 4) and abs(x) < 2.2 and abs(last[0][0]) < 2.2:
                        col = AMBER
                    points = [last[j], row[j], row[j + 1], last[j + 1]]
                    m.face("Paint", col, *(points if side > 0 else points[::-1]))
            last = row
        for x in [-0.89, -0.145, 0.87]:
            if lod < 2:
                for a, b in zip(
                    [
                        (0.264, 0.851),
                        (0.324, 0.862),
                        (0.747, 0.869),
                        (0.785, 0.868),
                        (0.888, 0.85),
                    ],
                    [
                        (0.324, 0.862),
                        (0.747, 0.869),
                        (0.785, 0.868),
                        (0.888, 0.85),
                        (0.943, 0.803),
                    ],
                ):
                    m.face(
                        "Trim",
                        BLACK,
                        (x - 0.005, a[0], side * (a[1] + 0.003)),
                        (x + 0.005, a[0], side * (a[1] + 0.003)),
                        (x + 0.005, b[0], side * (b[1] + 0.003)),
                        (x - 0.005, b[0], side * (b[1] + 0.003)),
                    )
        for x in [-0.74, 0.015]:
            m.box("Trim", BLACK, (x, 0.819, side * 0.865), (0.163, 0.038, 0.016))
            m.box("Chrome", STEEL, (x, 0.826, side * 0.876), (0.15, 0.021, 0.012))
        m.box("Trim", BLACK, (0, 0.244, side * 0.837), (1.82, 0.055, 0.029))
        if not lod:
            for i in range(23):
                m.box(
                    "Trim",
                    "756e61",
                    (-0.86 + 0.006 * i, 0.279 + 0.032 * sin(i * 7), side * 0.857),
                    (0.004, 0.006, 0.005),
                )
        # Mirror stalk and housing.
        m.box("Trim", BLACK, (0.718, 0.979, side * 0.8), (0.13, 0.047, 0.125))
        m.box("Paint", paint, (0.72, 1.03, side * 0.838), (0.119, 0.089, 0.1))
        m.box("Chrome", "839cac", (0.657, 1.03, side * 0.838), (0.009, 0.066, 0.087))
    m.box("Trim", BLACK, (0, 0.416, 0), (4.34, 0.35, 1.05))
    for s in (-1, 1):
        front = s == 1
        y = 0.646 if front else 0.785
        m.box(
            "Paint",
            paint,
            (s * 2.194, 0.52 if front else 0.586, 0),
            (0.064, 0.416 if front else 0.55, 1.43),
        )
        m.box("Trim", BLACK, (s * 2.228, 0.36, 0), (0.033, 0.11, 1.39))
        m.box("Trim", BLACK if front else paint, (s * 2.23, y, 0), (0.02, 0.155, 0.77))
        for side in [-1, 1]:
            m.box(
                "Lights",
                "c1d7e0" if front else "bb1627",
                (s * 2.233, y, side * 0.554),
                (0.025, 0.124, 0.346),
            )
            m.box(
                "Lights",
                "fff7d7" if front else "ff4351",
                (s * 2.25, y + 0.028, side * 0.543),
                (0.009, 0.021, 0.29),
            )
            m.box(
                "Lights", AMBER, (s * 2.25, y - 0.024, side * 0.688), (0.01, 0.05, 0.05)
            )
            if not lod:
                col = "d1dae2" if front else "bd1123"
                corners = [
                    (s * x, side * z)
                    for x, z in [(2.24, 0.727), (2.16, 0.787), (2.02, 0.829)]
                ]
                m.strip(
                    "Lights",
                    col,
                    [(x, y - 0.053, z) for x, z in corners],
                    [(x, y + 0.053, z) for x, z in corners],
                )
                for i in range(2):
                    x = s * 2.254
                    z = side * (0.449 + 0.128 * i)

                    def lens(r):
                        return [
                            (x, y - 0.008 + r * sin(t), z + r * cos(t))
                            for t in np.linspace(0, tau, 21)
                        ]

                    m.strip(
                        "Lights",
                        "fbfcff" if front else "ff5546",
                        lens(0.039),
                        lens(0.029),
                    )
                    m.strip(
                        "Lights",
                        "8499a6" if front else "911025",
                        lens(0.029),
                        lens(0.001),
                    )
                m.box(
                    "Chrome",
                    STEEL,
                    (s * 2.248, 0.36, side * 0.574),
                    (0.01, 0.029, 0.155),
                )
        if lod < 2:
            for i in range(4 if front else 1):
                m.box(
                    "Chrome",
                    "67737b",
                    (s * 2.244, y - 0.054 + i * 0.034, 0),
                    (0.01, 0.009, 0.754),
                )
        m.box("Trim", "e9eadf", (s * 2.249, 0.49, 0), (0.018, 0.117, 0.458))
        m.box("Trim", "296497", (s * 2.261, 0.538, 0), (0.008, 0.017, 0.456))
        if not lod:
            m.box("Chrome", STEEL, (s * 2.253, y, 0), (0.009, 0.049, 0.087))
            for i in range(7):
                m.box(
                    "Trim",
                    BLACK,
                    (s * 2.261, 0.475, (i - 3) * 0.05),
                    (0.006, 0.045, 0.024),
                )


def cabin(m, paint, taxi, lod):
    # Shoulder, pillars and crown share the same glass perimeter.
    for side in [-1, 1]:
        lower = [
            (-1.55, 0.979, side * 0.724),
            (-1.26, 0.974, side * 0.742),
            (-0.16, 0.96, side * 0.751),
            (1.01, 0.945, side * 0.728),
            (1.11, 0.945, side * 0.715),
        ]
        upper = [
            (-0.936, 1.398, side * 0.594),
            (-0.793, 1.424, side * 0.609),
            (-0.226, 1.439, side * 0.618),
            (0.294, 1.417, side * 0.603),
            (0.372, 1.395, side * 0.595),
        ]
        for i in range(4):
            if i in (0, 3):
                m.face("Paint", paint, lower[i], lower[i + 1], upper[i + 1], upper[i])
            else:
                m.face(
                    "Glass", "65879b", lower[i], lower[i + 1], upper[i + 1], upper[i]
                )
                if i == 1:
                    m.box(
                        "Trim",
                        BLACK,
                        (-0.193, 1.195, side * 0.685),
                        (0.089, 0.49, 0.045),
                        -side * 0.27,
                    )
        for edge in [upper, lower]:
            m.strip("Trim", BLACK, edge, [(x, y + 0.025, z) for x, y, z in edge])
        crown = [(x, min(1.47, y + 0.041), 0) for x, y, z in upper]
        m.strip("Paint", paint, *([upper, crown] if side > 0 else [crown, upper]))
        m.strip(
            "Paint", paint, lower, [(x, y - 0.044, side * 0.813) for x, y, z in lower]
        )
        for i in [0, -1]:
            a, b = lower[i], upper[i]
            m.face(
                "Glass",
                "6b8b9c",
                a,
                b,
                (b[0], b[1] + 0.041, 0),
                (a[0], a[1] + 0.021, 0),
            )
            m.face(
                "Trim",
                BLACK,
                a,
                b,
                (b[0], b[1], b[2] * 0.95),
                (a[0], a[1], a[2] * 0.95),
            )
        if lod < 2:
            m.box(
                "Cabin",
                "343336",
                (0.048, 0.828, side * 0.367),
                (0.163, 0.59, 0.494),
                0.18,
            )
            m.box(
                "Cabin",
                "68625d",
                (0.12, 0.86, side * 0.367),
                (0.106, 0.44, 0.348),
                0.18,
            )
            m.box("Cabin", "393739", (0.27, 0.556, side * 0.367), (0.47, 0.165, 0.494))
            m.box(
                "Cabin", "383638", (-0.015, 1.18, side * 0.367), (0.136, 0.177, 0.256)
            )
            m.box("Cabin", "403e3c", (-0.93, 1.041, side * 0.37), (0.118, 0.15, 0.267))
            m.box("Cabin", BLACK, (0.79, 0.899, side * 0.463), (0.103, 0.053, 0.198))
    m.box("Cabin", "413f3e", (-0.95, 0.79, 0), (0.16, 0.489, 1.31), 0.22)
    m.box("Cabin", "363435", (-0.669, 0.54, 0), (0.535, 0.15, 1.31))
    m.box("Cabin", "282a2c", (0.873, 0.86, 0), (0.36, 0.19, 1.362))
    if lod == 2:
        return
    m.box("Cabin", BLACK, (0.518, 1.28, 0), (0.043, 0.075, 0.218))
    m.box("Cabin", BLACK, (0.50, 1.353, 0), (0.027, 0.099, 0.025))
    m.box("Chrome", STEEL, (0.493, 1.28, 0), (0.009, 0.059, 0.195))
    m.box("Cabin", BLACK, (0.48, 0.661, 0), (0.66, 0.25, 0.202))
    m.box("Cabin", "82969c", (0.684, 0.879, 0), (0.022, 0.105, 0.166))

    def loop(rad):
        return [
            (0.548 - 0.057 * cos(a), 0.905 + rad * cos(a), -0.382 + rad * sin(a))
            for a in np.linspace(0, tau, 25)
        ]

    m.strip("Cabin", BLACK, loop(0.13), loop(0.153))
    m.box("Cabin", BLACK, (0.548, 0.905, -0.382), (0.057, 0.055, 0.293))
    if taxi:
        m.box("Cabin", "161819", (0.788, 1.005, 0), (0.091, 0.074, 0.17))
        m.box("Cabin", "e63d2f", (0.739, 1.005, 0), (0.005, 0.032, 0.107))


def sign(m, lod):
    m.box("Trim", BLACK, (-0.14, 1.479, 0), (0.233, 0.032, 0.486))
    m.box("Lights", "ffd45a", (-0.14, 1.563, 0), (0.193, 0.143, 0.454))
    if lod == 2:
        return
    glyphs = [
        "111010010010010",
        "010101111101101",
        "101101010101101",
        "111010010010111",
    ]
    for s in [-1, 1]:
        for i, g in enumerate(glyphs):
            for j, pixel in enumerate(g):
                if pixel == "1":
                    z = (i * 4 + j % 3 - 7) * 0.022
                    m.box(
                        "Trim",
                        BLACK,
                        (-0.14 + s * 0.098, 1.604 - j // 3 * 0.021, -s * z),
                        (0.004, 0.022, 0.023),
                    )


def main():
    logging.basicConfig(level=logging.INFO)
    for taxi in (False, True):
        for lod in range(3):
            model = Model(lod)
            paint = "f3f2ec" if taxi else "336884"
            shell(model, paint, taxi, lod)
            cabin(model, paint, taxi, lod)
            wheels(model, lod)
            if taxi:
                sign(model, lod)
            model.save(ROOT / f"{'taxi' if taxi else 'civil'}-{lod}.glb")


if __name__ == "__main__":
    main()
