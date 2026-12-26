"""Build metre-scale, skinned GLBs from the licensed Buceo civilian mesh."""

import io
import json
import logging
import struct
import subprocess
from math import acos, atan2, cos, hypot, sin, tau
from pathlib import Path

import numpy as np
from PIL import Image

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

    def collar(self, rows, n):
        first = len(self.points)
        for k, (y, a, c, x) in enumerate(rows):
            for i in range(n):
                angle = tau * i / n
                self.points.append((x + a * cos(angle), y, c * sin(angle)))
                self.joints.append([1, 0, 0, 0])
                self.weights.append([1, 0, 0, 0])
                if k:
                    p = first + (k - 1) * n + i
                    q = first + (k - 1) * n + (i + 1) % n
                    self.faces.extend([(p, p + n, q), (q, p + n, q + n)])
        end = first + (len(rows) - 1) * n
        for i in range(1, n - 1):
            self.faces.extend(
                [(first, first + i, first + i + 1), (end, end + i + 1, end + i)]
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
        normals = self.normals
        attrs = {
            "POSITION": self.data(p, "VEC3", bounds=True),
            "NORMAL": self.data(normals, "VEC3"),
            "TEXCOORD_0": self.data(self.uv, "VEC2"),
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
        doc["images"] = []
        doc["textures"] = []
        for atlas in self.atlases:
            stream = io.BytesIO()
            atlas.save(
                stream, format="JPEG", quality=[92, 85, 80][self.lod], optimize=True
            )
            payload = stream.getvalue()
            doc["textures"].append({"source": len(doc["images"])})
            doc["images"].append(
                {"bufferView": len(doc["bufferViews"]), "mimeType": "image/jpeg"}
            )
            doc["bufferViews"].append(
                {"buffer": 0, "byteOffset": len(self.buf), "byteLength": len(payload)}
            )
            self.buf.extend(payload)
            self.buf.extend(bytes(-len(self.buf) % 4))
        material = doc["materials"][0]
        material["pbrMetallicRoughness"]["baseColorTexture"] = {"index": 0}
        if len(self.atlases) > 1:
            material["normalTexture"] = {"index": 1, "scale": 0.65}
            material["pbrMetallicRoughness"]["metallicRoughnessTexture"] = {"index": 2}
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


class Civilian:
    """Read the tightly packed, uncompressed streams exported by rocketbox.py."""

    def __init__(self):
        source = (
            Path(__file__).resolve().parents[2]
            / "web/public/models/buceo/rocketbox/civilian.glb"
        )
        raw = source.read_bytes()
        size = struct.unpack_from("<I", raw, 12)[0]
        self.doc = json.loads(raw[20 : 20 + size])
        self.binary = raw[28 + size :]
        self.names = [
            self.doc["nodes"][j]["name"] for j in self.doc["skins"][0]["joints"]
        ]
        assert len(self.names) == 80 and self.names[35] == "Bip01 L UpperArm"

    def view(self, index):
        v = self.doc["bufferViews"][index]
        start = v.get("byteOffset", 0)
        return self.binary[start : start + v["byteLength"]]

    def read(self, index):
        a = self.doc["accessors"][index]
        return np.frombuffer(
            self.view(a["bufferView"]),
            {5126: "f", 5123: "H", 5121: "B", 5125: "I"}[a["componentType"]],
        ).reshape(a["count"], -1)

    def atlas(self, size, kind, scarf):
        # Pack body and face side by side, reserving a small patch for knitwear.
        atlas = Image.new("RGB", (size * 2, size))
        for part in range(2):
            image = Image.open(
                io.BytesIO(self.view(self.doc["images"][part * 3 + kind]["bufferView"]))
            ).convert("RGB")
            if not part and kind == 1:
                rgb = np.asarray(image, dtype=float)
                r, g, _b = rgb.transpose(2, 0, 1)
                y, x = np.indices(r.shape) / len(r)
                trousers = (y < 0.43) & ((x < 0.29) | (x > 0.71))
                cloth = (
                    (y < 0.818) | ((x > 0.31) & (x < 0.69) & (y < 0.878))
                ) & ~trousers
                shirt = (r > g * 1.18) & cloth
                rgb[cloth] *= [2.05, 1.50, 1.12] if scarf else [0.78, 1.26, 1.46]
                if scarf:
                    rgb[trousers] = g[trousers, None] * [1.57, 1.41, 1.16]
                    rgb[shirt] = g[shirt, None] * [1.38, 1.58, 1.72]
                else:
                    rgb[shirt] = g[shirt, None] * [1.98, 1.84, 1.6]
                image = Image.fromarray(np.clip(rgb, 0, 255).astype("uint8"))
            if kind == 0:
                rgb = np.array(image)
                rgb[:, :, 1] = np.maximum(rgb[:, :, 1], 165 if part else 182)
                image = Image.fromarray(rgb)
            atlas.paste(
                image.resize((size, size), Image.Resampling.LANCZOS), (part * size, 0)
            )
        if scarf:
            patch = atlas.crop((0, 0, size // 5, size // 8))
            yy, xx = np.indices((patch.height, patch.width))
            knit = np.array([[0, 210, 0], [134, 53, 35], [128, 128, 255]])[kind]
            weave = (
                1 + 0.12 * np.cos(xx * tau / 5) + 0.055 * np.sin(yy * tau / 7)
                if kind == 1
                else 1
            )
            patch = Image.fromarray(
                np.broadcast_to(
                    np.asarray(weave)[..., None] * knit, (patch.height, patch.width, 3)
                ).astype("uint8")
            )
            atlas.paste(patch, (size, 0))
        return atlas


def refit(source, part):
    attrs = part["attributes"]

    def read(key):
        return source.read(attrs[key])

    # +Z to +X. Lower each arm about its clavicle using the source weights.
    xyz = read("POSITION")[:, [2, 1, 0]].copy()
    xyz[:, 2] *= -1
    x, y, z = xyz.T
    ids = read("JOINTS_0")
    original = read("WEIGHTS_0")
    lookup = np.zeros(80, dtype=int)
    lookup[1:5] = 1
    lookup[5:34] = 2
    for b, arm, leg in [(3, 35, 72), (8, 54, 76)]:
        lookup[arm - 1] = 1
        lookup[arm] = b + 3
        lookup[arm + 1 : arm + 18] = b + 4
        lookup[leg : leg + 4] = [b, b + 1, b + 2, b + 2]
    weights = np.zeros((len(x), 13))
    np.add.at(weights, (np.arange(len(x))[:, None], lookup[ids]), original)
    arm = weights[:, [6, 7, 11, 12]].sum(1)
    side = np.sign(z)
    u = abs(z) - 0.21
    v = y - 1.428
    angle = 0.69
    z += side * arm * (u * cos(angle) + v * sin(angle) - u + 0.014)
    y += arm * (v * cos(angle) - u * sin(angle) - v)
    x -= arm * np.maximum(1.11 - y, 0) * 0.26
    # Narrow the stance and shape the jaw and brow independently of the clothing.
    z *= 1 - 0.11 * np.clip((0.91 - y) / 0.48, 0, 1) * (1 - arm)
    z *= 1 + 0.055 * np.exp(-(((y - 1.63) / 0.042) ** 2))
    y[:] = np.interp(
        y, [0, 0.497, 0.895, 1.428, 1.8095901], [0, 0.50, 0.909, 1.394, 1.765]
    )
    y[y < 0.004] = 0
    for s, joint in [(-1, 5), (1, 10)]:
        sole = (y < 0.085) & (z * s > 0)
        weights[sole] = 0
        weights[sole, joint] = 1
    joints = np.argsort(-weights, axis=1)[:, :4]
    w = np.take_along_axis(weights, joints, axis=1)
    return xyz, joints, w / w.sum(1)[:, None]


def reduce_mesh(points, faces, uv, normals, target):
    payload = {
        "positions": points.flatten().tolist(),
        "triangles": faces.flatten().tolist(),
        "attributes": np.column_stack([uv, normals]).flatten().tolist(),
        "target": target,
    }
    result = subprocess.run(
        ["node", str(Path(__file__).with_name("simplify.cjs"))],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        check=True,
    )
    return np.array(json.loads(result.stdout)).reshape(-1, 3)


def build(source, lod, scarf):
    m = Asset(lod)
    streams = []
    # The opaque scalp is painted in the head map. Omit the separate cutout cards.
    for index, part in enumerate(source.doc["meshes"][0]["primitives"][:2]):
        p, joints, weights = refit(source, part)
        f = source.read(part["indices"]).reshape(-1, 3)
        uv = source.read(part["attributes"]["TEXCOORD_0"]).copy()
        uv[:, 0] = (uv[:, 0] + index) / 2
        normals = source.read(part["attributes"]["NORMAL"])[:, [2, 1, 0]].copy()
        normals[:, 2] *= -1
        if lod:
            f = reduce_mesh(
                p, f, uv, normals, [(0, 0), (2450, 1200), (660, 260)][lod][index]
            )
        keep, remap = np.unique(f.flatten(), return_inverse=True)
        streams.append(
            (p[keep], joints[keep], weights[keep], uv[keep], remap.reshape(-1, 3))
        )
    if scarf:
        rows = [
            (1.395, 0.133, 0.126, 0.020),
            (1.428, 0.151, 0.133, 0.014),
            (1.454, 0.132, 0.123, 0.012),
            (1.49, 0.138, 0.113, 0.012),
            (1.528, 0.109, 0.10, 0.012),
        ]
        if lod == 2:
            rows = rows[::2]
        n = [24, 16, 6][lod]
        m.collar(rows, n)
        scarf_points = np.array(m.points)
        for i, (x, y, z) in enumerate(scarf_points):
            scarf_points[i, 1] -= 0.065 * max(x, 0) / 0.12 + 0.017 * sin(z * 23)
        uv = np.array(
            [
                (0.51 + 0.075 * (i % n) / n, 0.015 + 0.09 * (i // n) / len(rows))
                for i in range(len(m.points))
            ]
        )
        streams.append((scarf_points, m.joints, m.weights, uv, np.array(m.faces)))
    m.points, m.joints, m.weights, m.uv = [
        np.concatenate(items) for items in list(zip(*streams))[:4]
    ]
    offsets = np.cumsum([0] + [len(stream[0]) for stream in streams])
    m.faces = np.concatenate(
        [stream[4] + offsets[i] for i, stream in enumerate(streams)]
    )
    a, b, c = m.points[m.faces].transpose(1, 0, 2)
    _, shared = np.unique(m.points.round(5), axis=0, return_inverse=True)
    normals = np.zeros_like(m.points)
    for i in range(3):
        np.add.at(normals, shared[m.faces[:, i]], np.cross(b - a, c - a))
    m.normals = normals[shared]
    m.normals[np.linalg.norm(m.normals, axis=1) < 1e-10] = [0, 1, 0]
    m.normals /= np.maximum(1e-10, np.linalg.norm(m.normals, axis=1)[:, None])
    m.atlases = [source.atlas([1024, 512, 128][lod], 1, scarf)]
    if lod == 0:
        m.atlases.extend([source.atlas(512, 2, scarf), source.atlas(256, 0, scarf)])
    return m


def main():
    logging.basicConfig(level=logging.INFO)
    source = Civilian()
    for name in ["jacket", "scarf"]:
        for lod in range(3):
            build(source, lod, name == "scarf").save(
                Path(__file__).with_name(f"{name}-{lod}.glb")
            )


if __name__ == "__main__":
    main()
