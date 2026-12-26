"""Original street lights in metres. The arm points along local +X."""

import itertools
import json
import math
import struct
from pathlib import Path
from typing import ClassVar

import numpy as np
from art.technical.rivera.generate import Kit
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
TYPES = ("arc", "classic")
# Base sRGB, roughness, metalness.
PALETTE = {
    "steel": ("838e92", 148, 122),
    "cement": ("aaa696", 222, 0),
    "collar": ("495359", 154, 98),
    "rim": ("b3b7b3", 112, 163),
    "door": ("626f72", 170, 85),
    "base": ("6d7475", 180, 91),
    "black": ("262a2a", 197, 4),
    "warning": ("d3ad4a", 190, 1),
    "glass": ("dce4e3", 98, 0),
    "hood": ("64737a", 142, 110),
    "cap": ("a4a8a1", 150, 96),
    "bolt": ("b0a598", 137, 117),
}


def atlas():
    rng = np.random.default_rng(412)
    maps = [Image.new("RGB", (512, 512)) for _ in range(2)]
    y, x = np.mgrid[:128, :128] / 127
    for i, (key, (rgb, rough, metal)) in enumerate(PALETTE.items()):
        grain = rng.normal(size=x.shape)
        streak = np.asarray(
            Image.fromarray(rng.normal(size=(5, 38)).astype("f")).resize((128, 128))
        )
        noise = grain * 4 + streak * 3
        if key == "cement":
            noise += grain * 10 + streak * 6 - 40 * (grain < -2)
        if key in ("door", "base", "steel", "cement"):
            noise -= y**6 * (39 + streak * 16)
        color = np.array(list(bytes.fromhex(rgb))) + noise[:, :, None]
        if key in ("door", "base", "bolt"):
            edge = np.minimum.reduce([x, y, 1 - x, 1 - y])
            color[(grain + streak + np.maximum(0, 1 - edge * 7) * 3) > 3.7] = [
                131,
                77,
                42,
            ]
        if key == "warning":
            color[:] = [55, 59, 57]
        paint = Image.fromarray(color.clip(0, 255).astype("B"))
        if key == "warning":
            pen = ImageDraw.Draw(paint)
            pen.polygon([(64, 12), (116, 108), (12, 108)], fill="#e8bb41")
            pen.polygon(
                [(71, 34), (46, 73), (63, 71), (54, 98), (85, 59), (67, 62)],
                fill="#27292b",
            )
        mr = np.stack([x * 0, rough - noise * 0.38, x * 0 + metal], axis=2)
        for target, img in zip(
            maps, (paint, Image.fromarray(mr.clip(0, 255).astype("B"))), strict=True
        ):
            target.paste(img, (128 * (i % 4), 128 * (i // 4)))
    for img, name in zip(maps, ("paint", "surface"), strict=True):
        img.quantize(192, dither=Image.Dither.NONE).save(ROOT / f"{name}.png")


class Lamp(Kit):
    output = ROOT
    rects: ClassVar = {
        key: (256 * (i % 4), 256 * (i // 4), 256, 256) for i, key in enumerate(PALETTE)
    }

    def __init__(self, kind, lod):
        super().__init__()
        self.arc = kind == "arc"
        self.lod = lod
        self.n = (16, 10, 6)[lod]

    def occlusion(self, a):
        return np.interp(
            a[:, 1], [0, 0.11, 0.65, 1.4, 7.7, 8.5], [0.39, 0.67, 0.8, 1, 1, 0.87]
        )

    def tube(self, key, path, r, sides):
        # Parallel rings perpendicular to the tangent in the XY plane.
        rings = []
        for i, p in enumerate(path):
            dx, dy = np.subtract(path[min(i + 1, len(path) - 1)], path[max(i - 1, 0)])
            angle = math.atan2(dy, dx)
            ring = []
            for j in range(sides):
                t = math.tau * j / sides
                q = r * math.cos(t)
                ring.append(
                    (
                        p[0] - q * math.sin(angle),
                        p[1] + q * math.cos(angle),
                        r * math.sin(t),
                    )
                )
            rings.append(ring)
        for i, (a, b) in enumerate(itertools.pairwise(rings)):
            for j in range(sides):
                self.face(key, [a[j - 1], a[j], b[j], b[j - 1]])

                # One continuous UV strip through the elbow.
                v0 = self.rects[key][1] + 7
                for k in range(-4, 0):
                    v = (v0 + 242 * (1 - (i + int(k >= -2)) / (len(rings) - 1))) / 1024
                    self.parts[0][k] = (*self.parts[0][k][:-1], v)

    def pole(self):
        n = self.n
        near = self.lod == 0
        end = 7.37 if self.arc else 8.5
        self.lathe(
            "steel" if self.arc else "cement",
            0,
            0,
            0,
            [
                (0.11 if self.arc else 0.145, 0),
                (0.07 if self.arc else 0.092, end),
                (0.001, end),
            ],
            n,
        )
        if self.arc:
            # Tangential quarter bend with a short horizontal spigot.
            steps = (10, 6, 3)[self.lod]
            path = [(0, 7.26)]
            for t in np.linspace(0, math.pi / 2, steps + 1):
                path.append((1.08 * (1 - math.cos(t)), 7.36 + 1.08 * math.sin(t)))
            path.append((1.57, 8.44))
            self.tube("steel", path, 0.065, (10, 7, 5)[self.lod])
        else:
            self.tube("rim", [(0.025, 8.43), (1.58, 8.43)], 0.048, (10, 7, 5)[self.lod])
            self.tube("steel", [(0.03, 7.68), (0.98, 8.43)], 0.03, (8, 6, 4)[self.lod])
        if self.lod == 2:
            self.lathe("base", 0, 0, 0, [(0.17, 0), (0.145, 0.65), (0.095, 0.67)], 6)
            return
        if self.arc:
            self.lathe(
                "base",
                0,
                0,
                0,
                [
                    (0.196, 0),
                    (0.196, 0.065),
                    (0.148, 0.083),
                    (0.139, 0.59),
                    (0.109, 0.65),
                ],
                n,
            )
            if near:
                for i in range(6):
                    a = i * math.pi / 3
                    self.lathe(
                        "bolt",
                        0.17 * math.cos(a),
                        0.07,
                        0.17 * math.sin(a),
                        [(0.016, 0), (0.016, 0.024), (0.001, 0.024)],
                        6,
                    )
        for y, r in (
            [(0.61, 0.137), (7.29, 0.083)]
            if self.arc
            else [(7.68, 0.116), (8.406, 0.116), (1.02, 0.156), (0.59, 0.158)]
        ):
            self.lathe(
                "collar",
                0,
                y,
                0,
                [(r - 0.023, -0.045), (r, -0.04), (r, 0.04), (r - 0.023, 0.045)],
                n,
            )
        w = 0.076 if self.arc else 0.108
        y = 0.326 if self.arc else 0.81
        z = 0.157 if self.arc else 0.24
        self.block("collar", -w, w, y - 0.208, y + 0.208, 0.082, z)
        self.block("door", 0.009 - w, w - 0.009, y - 0.198, y + 0.198, z, z + 0.012)
        if near:
            self.block(
                "warning",
                -0.045,
                0.045,
                y - 0.035,
                y + 0.055,
                z + 0.012,
                z + 0.014,
                True,
            )
            for s in (-1, 1):
                self.block(
                    "bolt",
                    -0.009,
                    0.009,
                    y + s * 0.16 - 0.009,
                    y + s * 0.16 + 0.009,
                    z + 0.012,
                    z + 0.021,
                )
                self.block(
                    "rim",
                    -w - 0.005,
                    -w + 0.01,
                    y + s * 0.116 - 0.024,
                    y + s * 0.116 + 0.024,
                    z - 0.006,
                    z + 0.017,
                )
            if not self.arc:
                self.tube(
                    "black",
                    [(0.069, 0.68), (0.21, 0.52), (0.20, 0.35), (0.06, 0.29)],
                    0.013,
                    6,
                )
            else:
                self.lathe(
                    "rim",
                    0,
                    0.102,
                    0,
                    [(0.14, -0.01), (0.151, -0.01), (0.151, 0.01), (0.14, 0.01)],
                    n,
                )

    def head(self):
        # Revolved elliptical housing and lens. Squared shoulders on the LED.
        def oval(key, profile):
            start = len(self.parts[key == "glass"])
            part = self.parts[key == "glass"]
            self.lathe(key, 0, 0, 0, profile, self.n)
            for j in range(start, len(part)):
                x, y, z, u, v, w, s, t = part[j]
                normal = np.array([u / 2, v, w])
                normal /= np.linalg.norm(normal)
                part[j] = (1.8 + 2 * x, y, z, *normal, s, t)

        if self.arc:
            oval(
                "hood",
                [
                    (0.001, 8.365),
                    (0.19, 8.365),
                    (0.192, 8.42),
                    (0.157, 8.489),
                    (0.001, 8.495),
                ],
            )
            if self.lod == 0:
                for i in range(-4, 5):
                    x = 1.8 + i * 0.052
                    self.block(
                        "collar", x - 0.009, x + 0.009, 8.478, 8.513, -0.106, 0.106
                    )
            count = (4, 2, 1)[self.lod]
            for i in range(count):
                x = 1.8 + (i - (count - 1) / 2) * 0.42 / count
                w = 0.19 / count
                self.block("glass", x - w, x + w, 8.344, 8.372, -0.095, 0.095)
        else:
            oval(
                "cap",
                [
                    (0.001, 8.397),
                    (0.181, 8.397),
                    (0.19, 8.438),
                    (0.158, 8.504),
                    (0.084, 8.56),
                    (0.001, 8.565),
                ],
            )
            oval("glass", [(0.001, 8.303), (0.101, 8.326), (0.153, 8.4)])
        if self.lod < 2:
            y = 8.372 if self.arc else 8.405
            oval(
                "black",
                [
                    (0.17, y - 0.007),
                    (0.194, y - 0.007),
                    (0.194, y + 0.007),
                    (0.17, y + 0.007),
                ],
            )
            self.tube("collar", [(1.276, 8.435), (1.56, 8.435)], 0.078, 8)
            if self.lod == 0:
                self.tube("rim", [(1.30, 8.435), (1.33, 8.435)], 0.083, 10)
                for s in (-1, 1):
                    self.block(
                        "rim",
                        1.78,
                        1.82,
                        y - 0.022,
                        y + 0.035,
                        s * 0.19 - 0.009,
                        s * 0.19 + 0.009,
                    )

    def export(self, name):
        self.pole()
        self.head()
        self.save(name)
        # Replace Kit's transparent pane by an opaque independently driven optic.
        path = self.output / f"{name}.glb"
        raw = path.read_bytes()
        size = struct.unpack_from("<I", raw, 12)[0]
        doc = json.loads(raw[20 : 20 + size])
        doc["materials"][1] = {
            "name": "Optic",
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.56, 0.60, 0.62, 1],
                "metallicFactor": 0,
                "roughnessFactor": 0.4,
            },
            "emissiveFactor": [0, 0, 0],
        }
        doc["nodes"][0]["extras"] = {
            "lightAnchor": [1.8, 8.38, 0],
            "nightColor": "#ffe0b8",
            "nightGain": 3,
        }
        header = json.dumps(doc, separators=(",", ":")).encode()
        header += b" " * (-len(header) % 4)
        tail = raw[20 + size :]
        path.write_bytes(
            struct.pack(
                "<4sIII4s",
                b"glTF",
                2,
                20 + len(header) + len(tail),
                len(header),
                b"JSON",
            )
            + header
            + tail
        )


def main():
    atlas()
    for kind in TYPES:
        for lod in range(3):
            Lamp(kind, lod).export(f"{kind}-{lod}")


if __name__ == "__main__":
    main()
