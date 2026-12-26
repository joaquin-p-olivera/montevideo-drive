"""Build metre-scale, vertex-coloured skinned glTFs from horizontal sections."""

import json
import logging
import struct
from math import acos, atan2, cos, hypot, sin, tau
from pathlib import Path

import numpy as np

# Bind positions in simulation space. Bilateral blocks share the same offsets.
bones = [
    ("hips", None, (0, 0.94, 0)),
    ("chest", 0, (0, 1.12, 0)),
    ("head", 1, (0, 1.51, 0)),
]
for side, label in [(-1, "L"), (1, "R")]:
    b = len(bones)
    for name, parent, y, z in [
        ("thigh", 0, 0.94, 0.092),
        ("shin", b, 0.50, 0.092),
        ("shoe", b + 1, 0.06, 0.092),
        ("arm", 1, 1.389, 0.207),
        ("forearm", b + 3, 1.084, 0.232),
    ]:
        bones.append((name + label, parent, (0, y, side * z)))


def pose(clip, t):
    # A half-cycle advances 60 cm. Start accelerates from rest over one half-cycle.
    start = clip == "start"
    moving = clip == "walk" or start
    wave = sin(tau * t)
    phase = t if not start else 0.5 * t
    sway = cos(tau * phase) if moving else 0
    if start:
        sway *= t
    drop = (
        (0.014 + 0.047 * (t**2 if start else 1 - 4 * (phase % 0.5)) ** 2)
        if moving
        else 0.005 + 0.002 * wave
    )
    if start:
        drop -= 0.009 * (1 - t) ** 2
    glance = 0.56 * sin(tau * t) ** 3 if clip == "wait" else 0.055 * wave
    if start:
        glance = 0.055 * sin(tau * phase) * t
    # Allow 0.1 mm for interpolation between baked support keys.
    result = {(0, "translation"): [0, 0.9401 - drop, 0]}

    def rot(i, a, axis=2):
        v = [0.0, 0.0, 0.0, cos(a / 2)]
        v[axis] = sin(a / 2)
        result[i, "rotation"] = v

    rot(1, -0.052 * sway if moving else 0.012 * wave, 1)
    rot(2, glance, 1)
    for s, b in [(-1, 3), (1, 8)]:
        u = (phase + (0.5 if s == 1 else 0)) % 1
        x = h = 0
        if start:
            x = -0.30 * t * t + (0.6 * t * t * (3 - 2 * t) if s == 1 else 0)
            if s == 1:
                h = 0.078 * sin(tau * t / 2)
        elif moving:
            x = 0.30 - 1.2 * u
            if u >= 0.5:
                v = 2 * u - 1
                x += 1.2 * v * v * (3 - 2 * v)
                h = 0.078 * sin(tau * v / 2)
        # Solve equal-length links for a level sole and forward knee.
        d = 0.88 - drop - h
        knee = acos(hypot(d, x) / 0.88)
        hip = atan2(x, d) + knee
        rot(b, hip)
        rot(b + 1, -2 * knee)
        rot(b + 2, 2 * knee - hip)
        rot(b + 3, -0.12 + s * 0.32 * sway + (0.022 * wave if not moving else 0))
        rot(b + 4, 0.26 - 0.07 * s * sway)
    return result


class Asset:
    def __init__(self, lod):
        self.lod = lod
        self.points = []
        self.faces = []
        self.colors = []
        self.weights = []
        self.joints = []
        self.buf = bytearray()
        self.doc = {
            "asset": {"version": "2.0", "generator": "Montevideo Drive P3D"},
            "bufferViews": [],
            "accessors": [],
            "animations": [],
            "nodes": [],
        }

    def loft(self, j, color, rows, n=None, z=0):
        # y, longitudinal radius, lateral radius, optional offset, shade, lateral shift
        n = n or [16, 10, 6][self.lod]
        first = len(self.points)
        rgb = (np.array(list(bytes.fromhex(color))) / 255) ** 2.2
        for k, row in enumerate(rows):
            y, a, c, x, light, d = (*row, *[0, 1, 0][len(row) - 3 :])
            joint, w = j(y) if callable(j) else (j, 0)
            for i in range(n):
                angle = tau * i / n
                self.points.append((x + a * cos(angle), y, z + d + c * sin(angle)))
                self.colors.append(rgb * light)
                self.joints.append([joint, joint + 1 if w else 0, 0, 0])
                self.weights.append([1 - w, w, 0, 0])
                if k:
                    p = first + (k - 1) * n + i
                    q = first + (k - 1) * n + (i + 1) % n
                    self.faces.extend([(p, p + n, q), (q, p + n, q + n)])
        end = first + (len(rows) - 1) * n
        for i in range(1, n - 1):
            self.faces.extend(
                [(first, first + i, first + i + 1), (end, end + i + 1, end + i)]
            )

    def oval(self, j, color, x, y, z, a, h, c, n=8):
        self.loft(
            j,
            color,
            [
                (y + h * t, a * r, c * r, x)
                for t, r in [(-1, 0.22), (-0.55, 0.84), (0, 1), (0.65, 0.77), (1, 0.2)]
            ],
            n,
            z,
        )

    def data(self, a, kind, dt="f", bounds=False):
        a = np.asarray(a, dtype=dt)
        view = len(self.doc["bufferViews"])
        self.doc["bufferViews"].append(
            {"buffer": 0, "byteLength": a.nbytes, "byteOffset": len(self.buf)}
        )
        self.buf.extend(a.tobytes())
        self.buf.extend(bytes(-len(self.buf) % 4))
        entry = {
            "bufferView": view,
            "type": kind,
            "count": len(a),
            "componentType": {"f": 5126, "H": 5123, "B": 5121}[dt],
        }
        if bounds:
            entry.update(
                min=a.min(0).reshape(-1).tolist(), max=a.max(0).reshape(-1).tolist()
            )
        self.doc["accessors"].append(entry)
        return view

    def save(self, path):
        p = np.array(self.points)
        f = np.array(self.faces)
        a, b, c = p[f].transpose(1, 0, 2)
        normals = np.zeros_like(p)
        for i in range(3):
            np.add.at(normals, f[:, i], np.cross(b - a, c - a))
        normals /= np.linalg.norm(normals, axis=1)[:, None]
        attrs = {
            "POSITION": self.data(p, "VEC3", bounds=True),
            "NORMAL": self.data(normals, "VEC3"),
            "COLOR_0": self.data(self.colors, "VEC3"),
            "JOINTS_0": self.data(self.joints, "VEC4", "B"),
            "WEIGHTS_0": self.data(self.weights, "VEC4"),
        }
        doc = self.doc
        mats = []
        for i, (name, parent, pos) in enumerate(bones):
            m = np.eye(4)
            m[3, :3] = -np.array(pos)
            mats.append(m)
            node = {
                "name": name,
                "translation": (
                    np.array(pos) - (bones[parent][2] if parent is not None else 0)
                ).tolist(),
            }
            if parent is not None:
                doc["nodes"][parent].setdefault("children", []).append(i)
            doc["nodes"].append(node)
        doc["nodes"].append({"mesh": 0, "skin": 0, "name": path.stem})
        doc.update(
            scene=0,
            scenes=[{"nodes": [0, len(bones)]}],
            skins=[
                {
                    "joints": list(range(len(bones))),
                    "skeleton": 0,
                    "inverseBindMatrices": self.data(mats, "MAT4"),
                }
            ],
            materials=[
                {"pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.82}}
            ],
            meshes=[
                {
                    "primitives": [
                        {
                            "attributes": attrs,
                            "indices": self.data(f.flatten(), "SCALAR", "H"),
                            "material": 0,
                        }
                    ]
                }
            ],
        )
        for clip, duration, count in [
            ("idle", 4, 32),
            ("wait", 3, 48),
            ("start", 0.5, 30),
            ("walk", 1, 60),
        ]:
            frames = [pose(clip, i / count) for i in range(count + 1)]
            time = self.data(np.linspace(0, duration, count + 1), "SCALAR", bounds=True)
            channels = []
            samplers = []
            for key in frames[0]:
                node, target = key
                channels.append(
                    {"sampler": len(samplers), "target": {"node": node, "path": target}}
                )
                samplers.append(
                    {
                        "input": time,
                        "output": self.data(
                            [frame[key] for frame in frames],
                            "VEC3" if target == "translation" else "VEC4",
                        ),
                    }
                )
            doc["animations"].append(
                {"name": clip, "channels": channels, "samplers": samplers}
            )
        doc["buffers"] = [{"byteLength": len(self.buf)}]
        meta = json.dumps(doc, separators=(",", ":"), allow_nan=False).encode()
        meta += b" " * (-len(meta) % 4)
        path.write_bytes(
            struct.pack(
                "<4sIIII",
                b"glTF",
                2,
                28 + len(meta) + len(self.buf),
                len(meta),
                0x4E4F534A,
            )
            + meta
            + struct.pack("<I4s", len(self.buf), b"BIN\0")
            + self.buf
        )
        logging.getLogger(__name__).info(
            "%s: %d triangles, %d bytes", path, len(f), path.stat().st_size
        )


def build(lod, jacket):
    m = Asset(lod)
    loft = m.loft
    oval = m.oval
    close = lod == 0
    far = lod == 2
    skin = "be7956"
    hair = "302323"
    denim = "374960" if jacket else "968369"
    cloth = "246064" if jacket else "b65339"
    trim = "163f44" if jacket else "873623"

    def torso(y):
        return 0, max(0, min(1, (y - 1.01) / 0.22))

    loft(
        0,
        denim,
        [(0.826, 0.08, 0.123), (0.91, 0.13, 0.177, -0.012), (0.99, 0.115, 0.155)],
    )
    body = [
        (0.916, 0.138, 0.186),
        (0.952, 0.144, 0.19, 0, 0.82),
        (1.01, 0.137, 0.17, 0.008),
        (1.105, 0.132, 0.166, 0.009),
        (1.25, 0.135, 0.19, 0.004),
        (1.34, 0.126, 0.212),
        (1.398, 0.097, 0.202),
        (1.435, 0.079, 0.112),
        (1.45, 0.068, 0.065),
    ]
    if close:
        body[2:2] = [(0.98, 0.148, 0.184, 0.005), (0.994, 0.14, 0.18, 0.006, 0.74)]
    loft(torso, cloth, body[::2] if far else body)
    loft(
        1,
        skin,
        [
            (1.41, 0.062, 0.067),
            (1.505, 0.053, 0.052, 0.005),
            (1.57, 0.067, 0.065, 0.012),
        ],
        6 if far else 12,
    )
    if not far:
        loft(
            1,
            trim,
            [
                (1.427, 0.086, 0.103),
                (1.446, 0.078, 0.082),
                (1.492 if jacket else 1.452, 0.073, 0.075),
            ],
        )
        loft(0, trim, [(0.901, 0.144, 0.193), (0.938, 0.147, 0.192)])
        if jacket:
            loft(
                torso,
                "b3aca0",
                [
                    (y, 0.004, 0.004, x + a + 0.001)
                    for y, a, _, *rest in body
                    for x in [rest[0] if rest else 0]
                ],
                5,
            )
            if close:
                for i in range(3):
                    oval(
                        1,
                        "ddd0ae",
                        0.14 - i * 0.002,
                        1.23 + i * 0.017,
                        -0.093,
                        0.004,
                        0.004,
                        0.018,
                        6,
                    )
        elif close:
            loft(
                1,
                "9d442e",
                [(1.21, 0.009, 0.036, 0.125), (1.30, 0.012, 0.044, 0.122)],
                8,
                -0.076,
            )
    # Jaw, cheeks, temples, hairline and swept crown.
    face = [
        (1.524, 0.044, 0.044, 0.049),
        (1.55, 0.079, 0.071, 0.027),
        (1.598, 0.092, 0.081, 0.017),
        (1.63, 0.095, 0.085, 0.012),
        (1.657, 0.096, 0.084, 0.014),
        (1.72, 0.088, 0.081, 0.008),
        (1.759, 0.047, 0.05),
    ]
    loft(2, skin, face[::2] if far else face)
    loft(
        2,
        hair,
        [
            (1.664, 0.103, 0.091, 0.001),
            (1.723, 0.106, 0.094, 0.009),
            (1.759, 0.084, 0.079, 0.018, 1.2, -0.009),
            (1.774, 0.044, 0.047, 0.022, 1, -0.015),
        ],
        6 if far else 16,
    )
    if not far:
        oval(2, hair, -0.067, 1.635, 0, 0.045, 0.092, 0.083, 12)
        loft(
            2,
            skin,
            [
                (1.59, 0.009, 0.015, 0.108),
                (1.602, 0.018, 0.018, 0.111),
                (1.643, 0.009, 0.009, 0.103),
            ],
            8,
        )
        oval(2, "754135", 0.105, 1.571, 0, 0.005, 0.004, 0.024)
        for s in [-1, 1]:
            oval(2, skin, 0.003, 1.605, s * 0.084, 0.02, 0.033, 0.012)
            oval(2, hair, 0.102, 1.646, s * 0.036, 0.006, 0.005, 0.023)
            oval(2, "40251f", 0.102, 1.628, s * 0.035, 0.005, 0.005, 0.013)
            if close:
                oval(2, hair, 0.033, 1.652, s * 0.079, 0.032, 0.045, 0.009)
                oval(2, "2f2521", 0.101, 1.581, s * 0.011, 0.006, 0.004, 0.015)
                oval(2, "894f3d", 0.009, 1.604, s * 0.094, 0.008, 0.017, 0.003)
    for s, b in [(-1, 3), (1, 8)]:
        z = s * 0.092

        def leg(y, b=b):
            return b, max(0, min(1, (0.57 - y) / 0.14))

        rows = [
            (0.089, 0.066, 0.061),
            (0.132, 0.071, 0.065, 0, 0.75),
            (0.17, 0.064, 0.059),
            (0.362, 0.077, 0.067, -0.014),
            (0.46, 0.073, 0.068),
            (0.5, 0.079, 0.071, 0.004, 0.87),
            (0.56, 0.081, 0.075),
            (0.735, 0.098, 0.087),
            (0.895, 0.108, 0.089),
            (0.95, 0.088, 0.078),
        ]
        if close:
            rows[2:2] = [
                (0.148, 0.077, 0.069, 0.003),
                (0.156, 0.071, 0.063, 0.004, 0.72),
            ]
        loft(leg, denim, rows[::2] if far else rows, z=z)
        loft(
            b + 2,
            "242931",
            [
                (0, 0.135, 0.057, 0.055),
                (0.05, 0.137, 0.061, 0.055),
                (0.079, 0.114, 0.06, 0.037),
                (0.126, 0.064, 0.056, -0.006),
            ],
            z=z,
        )
        if not far:
            loft(
                b + 2,
                "c5bba7",
                [(0, 0.137, 0.059, 0.055), (0.026, 0.14, 0.063, 0.055)],
                z=z,
            )
            if close:
                for i in range(4):
                    oval(
                        b + 2,
                        "a39686",
                        0.066 + 0.014 * i,
                        0.107 - 0.006 * i,
                        z,
                        0.005,
                        0.004,
                        0.037,
                        6,
                    )

        def sleeve(y, b=b):
            return b + 3, max(0, min(1, (1.14 - y) / 0.11))

        armz = s * 0.232
        arm = [
            (0.825, 0.038, 0.036),
            (0.992, 0.059, 0.053),
            (1.085, 0.048, 0.048, -0.006),
            (1.22, 0.059, 0.056),
            (1.36, 0.067, 0.066, 0, 1, -s * 0.019),
            (1.39, 0.056, 0.055, 0, 1, -s * 0.026),
            (1.409, 0.044, 0.04, 0, 1, -s * 0.036),
            (1.419, 0.027, 0.022, 0, 1, -s * 0.05),
        ]
        if jacket:
            loft(sleeve, cloth, arm, z=armz)
            if not far:
                loft(b + 4, trim, [(0.809, 0.04, 0.037), (0.85, 0.047, 0.044)], 8, armz)
        else:
            loft(sleeve, skin, arm[:4], z=armz)
            loft(b + 3, cloth, [(1.18, 0.066, 0.062), *arm[3:]], z=armz)
        loft(
            b + 4,
            skin,
            [
                (0.716 if close else 0.657, 0.034, 0.013, 0.012),
                (0.733, 0.045, 0.021, 0.01),
                (0.79, 0.044, 0.026),
                (0.847, 0.032, 0.032),
            ],
            6 if far else 10,
            armz,
        )
        if not far:
            oval(b + 4, skin, 0.044, 0.751, armz - s * 0.018, 0.016, 0.046, 0.014)
        if close:
            for i, length in enumerate([0.026, 0.035, 0.039, 0.034]):
                oval(
                    b + 4,
                    skin,
                    -0.018 + 0.018 * i,
                    0.727 - length,
                    armz - s * 0.006,
                    0.0095,
                    length,
                    0.011,
                    6,
                )
    return m


def main():
    logging.basicConfig(level=logging.INFO)
    for jacket, name in enumerate(["tee", "jacket"]):
        for lod in range(3):
            build(lod, jacket).save(Path(__file__).with_name(f"{name}-{lod}.glb"))


if __name__ == "__main__":
    main()
