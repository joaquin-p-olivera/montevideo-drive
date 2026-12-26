"""Original residential planting in metres. Ground pivot, +Y up, +Z street."""

import argparse
import json
import math
import struct
from pathlib import Path
from typing import ClassVar

import numpy as np
from art.technical.rivera.generate import Kit
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
TYPES = ("fern", "rosette", "geranium", "ivy", "hedge")
COLORS = {
    "clay": "b46340",
    "lip": "cf8058",
    "pot": "365654",
    "stone": "afa898",
    "soil": "413027",
    "stem": "58703a",
    "bark": "654630",
    "moss": "304927",
    "frond": "729039",
    "shade": "416537",
    "fleshy": "75a488",
    "sage": "518774",
    "flower": "c43445",
    "leaf": "55803d",
    "vine": "396540",
    "spray": "51803a",
}


def foliage(key, pen, rng):
    def leaf(x, y, dx, dy, w, color):
        length = math.hypot(dx, dy)
        u, v = -dy * w / length, dx * w / length

        def p(t, r=0):
            return x + t * dx + u * r, y + t * dy + v * r

        for side, k in ((1, 1), (-1, 0.81)):
            pen.polygon(
                [p(0), p(0.25, 0.79 * side), p(0.5, side), p(0.8, 0.56 * side), p(1)],
                fill=tuple(int(c * k) for c in color),
            )
        pen.line(
            (p(0), p(0.85)), fill=tuple(min(255, int(c * 1.27)) for c in color), width=1
        )

    if key == "moss":
        for _ in range(850):
            x, y = rng.uniform(-12, 268, 2)
            c = int(rng.uniform(34, 92))
            leaf(
                x,
                y,
                rng.uniform(-21, 21),
                rng.uniform(-30, -13),
                rng.uniform(5, 11),
                (c, c + 29, 33),
            )
    if key in ("frond", "shade"):
        base = bytes.fromhex(COLORS[key])
        pen.line([(128, 252), (128, 17)], fill="#99a24d", width=5)
        for i in range(17):
            w = (
                102
                * (0.42 + 0.62 * math.sin((i + 2) * math.pi / 20))
                * (1 - (i / 18) ** 4)
            )
            for s in (-1, 1):
                color = tuple(int(c * rng.uniform(0.88, 1.18)) for c in base)
                leaf(
                    128,
                    226 - i * 11.7,
                    w * s,
                    -rng.uniform(14, 30),
                    7 + i * 0.09,
                    color,
                )
        leaf(128, 44, 0, -34, 9, base)
    elif key == "flower":
        pen.line([(128, 253), (128, 104)], fill="#49723b", width=6)
        for i in range(21):
            r = math.sqrt(i) * 18
            x, y = 128 + r * math.cos(2.4 * i), 110 + r * math.sin(2.4 * i)
            for j in range(5):
                a = j * math.tau / 5 + i
                u, v = x + 11 * math.sin(a), y + 11 * math.cos(a)
                pen.ellipse(
                    (u - 12, v - 12, u + 12, v + 12),
                    fill=("#da3b4e", "#bd2038", "#f45b64", "#e74a51")[(i + j) % 4],
                    outline="#9b2332",
                )
            pen.ellipse((x - 4, y - 4, x + 4, y + 4), fill="#ffd5a0")
    elif key == "spray":
        pen.line([(128, 253), (128, 35)], fill="#66723b", width=5)
        for i in range(7):
            for s in (-1, 1):
                x = 128 + s * rng.uniform(41, 86)
                y = 206 - i * 24
                pen.line([(128, y + 26), (x, y)], fill="#6e803d", width=3)
                for j in range(4):
                    leaf(
                        x + (128 - x) * j / 4,
                        y + 6 * j,
                        s * rng.uniform(12, 32),
                        -rng.uniform(28, 50),
                        14,
                        (int(rng.integers(71, 117)), int(rng.integers(108, 156)), 57),
                    )
    elif key in ("vine", "leaf"):
        for i in range(180):
            a = math.tau * i / 180
            r = (
                (0.83 + 0.17 * math.cos(5 * a))
                if key == "vine"
                else (0.94 + 0.06 * math.cos(12 * a))
            )
            p = (128 + 114 * r * math.sin(a), 133 - 117 * r * math.cos(a))
            pen.line(
                [(128, 180), p], fill="#5b8642" if key == "leaf" else "#3c7248", width=6
            )
        for i in range(-2, 3):
            a = i * 1.23
            pen.line(
                [(128, 180), (128 + 96 * math.sin(a), 143 - 104 * math.cos(a))],
                fill="#9da95c",
                width=3,
            )
        pen.line([(128, 252), (128, 180)], fill="#698444", width=6)


def atlas(output):
    rng = np.random.default_rng(426)
    albedo = Image.new("RGBA", (1024, 1024))
    surface = Image.new("RGB", albedo.size)
    y, x = np.mgrid[:256, :256] / 255
    for i, (key, color) in enumerate(COLORS.items()):
        cut = key in ("frond", "shade", "vine", "leaf", "spray", "flower")
        tile = Image.new("RGBA", (256, 256), (*bytes.fromhex(color), 0 if cut else 255))
        foliage(key, ImageDraw.Draw(tile), rng)
        noise = rng.normal(size=x.shape)
        streak = np.asarray(
            Image.fromarray(rng.normal(size=(9, 45)).astype("f")).resize((256, 256))
        )
        dirt = 5 * noise + streak * 4 - 34 * y**5
        if key in ("clay", "lip", "stone", "soil"):
            dirt += noise * 10 + streak * 7
            dirt += np.sin(y * 150) * 3
        if key in ("fleshy", "sage"):
            dirt += np.exp(-(((x - 0.5) * 35) ** 2)) * 28 - 26 * y
        a = np.array(tile, dtype=float)
        a[:, :, :3] += dirt[:, :, None]
        pos = (i % 4 * 256, i // 4 * 256)
        albedo.paste(Image.fromarray(a.clip(0, 255).astype("B")), pos)
        rough = 149 if key == "pot" else 210 if i < 8 else 177
        surface.paste(
            Image.fromarray(
                np.stack([y * 0, rough - dirt * 0.46, y * 0], axis=2)
                .clip(0, 255)
                .astype("B")
            ),
            pos,
        )
    albedo.quantize(256, dither=Image.Dither.NONE).save(output / "paint.png")
    surface.quantize(128, dither=Image.Dither.NONE).save(output / "surface.png")


def radial(a):
    return np.array([math.cos(a), 0, math.sin(a)])


UP = np.array([0.0, 1.0, 0.0])


class Plant(Kit):
    rects: ClassVar = {
        k: (i % 4 * 256, i // 4 * 256, 256, 256) for i, k in enumerate(COLORS)
    }

    def __init__(self, kind, lod, seed):
        super().__init__()
        self.lod = lod
        self.rng = np.random.default_rng(seed + TYPES.index(kind))
        self.detail_rng = np.random.default_rng(seed + 77)
        self.kind = kind
        self.detail = lod == 0
        self.far = lod == 2
        self.n = (18, 11, 7)[lod]

    def occlusion(self, a):
        scale = {"ivy": 2.1, "hedge": 1, "rosette": 0.48}.get(self.kind, 0.8)
        return np.interp(a[:, 1] / scale, [0, 0.15, 0.45, 0.9], [0.48, 0.72, 0.83, 1])

    def ribbon(self, key, points, width, side):
        for i in range(len(points) - 1):
            p, q = points[i : i + 2]
            v = side * width[i]
            w = side * width[i + 1]
            self.face(key, [p - v, p + v, q + w, q - w])
            top = self.rects[key][1] + 7
            for j in range(-4, 0):
                t = (i + int(j >= -2)) / (len(points) - 1)
                self.parts[0][j] = (
                    *self.parts[0][j][:-1],
                    (top + 242 * (1 - t)) / 1024,
                )

    def stem(self, a, b, r=0.006, key="stem"):
        side = np.cross(b - a, [0.0, 0.0, 1.0])
        side /= np.linalg.norm(side)
        self.ribbon(key, [a, b], [r, r], side)
        if self.detail:
            other = np.cross(b - a, side)
            self.ribbon(key, [a, b], [r, r], other / np.linalg.norm(other))

    def pot(self, clay):
        h = 0.32 if clay else 0.205
        r = 0.172 if clay else 0.14
        profile = [(r * 0.7, 0), (r, h)]
        if self.detail:
            profile = [
                (r * 0.69, 0),
                (r * 0.69, 0.026),
                (r * 0.76, 0.041),
                (r, h - 0.042),
                (r * 0.99, h),
            ]
        self.lathe("clay" if clay else "pot", 0, 0, 0, profile, self.n)
        self.lathe(
            "lip" if clay else "pot",
            0,
            0,
            0,
            [
                (r * 0.93, h - 0.048),
                (r + 0.012, h - 0.045),
                (r + 0.012, h),
                (r - 0.016, h + 0.004),
                (r - 0.016, h - 0.025),
            ],
            self.n,
        )
        self.lathe("soil", 0, h - 0.021, 0, [(r - 0.014, 0), (0.001, 0)], self.n)
        return np.array([0, h - 0.025, 0])

    def fern(self):
        base = self.pot(True)
        for i in range((24, 14, 8)[self.lod]):
            a = i * 2.4 + self.rng.uniform(-0.18, 0.18)
            t = self.rng.uniform(0, 1)
            out = radial(a)
            length = 0.14 + 0.235 * t
            high = 0.47 - 0.52 * t
            path = [
                base
                + out * (0.046 + (length - 0.046) * k**0.78)
                + UP * (high * k + 0.19 * math.sin(k * math.pi) * (0.36 + t))
                for k in np.linspace(0, 1, (6, 4, 3)[self.lod])
            ]
            self.ribbon(
                "frond" if i % 3 else "shade",
                path,
                [0.072 + 0.026 * self.lod] * len(path),
                radial(a + math.pi / 2),
            )

    def rosette(self):
        base = self.pot(False)
        for i in range((30, 18, 10)[self.lod]):
            a = i * 2.4
            t = self.rng.uniform(0.08, 1)
            length = 0.04 + 0.18 * t
            rise = 0.34 - 0.255 * t
            out = radial(a)
            side = radial(a + math.pi / 2)
            path = [
                base,
                base + out * length * 0.48 + UP * rise * 0.46,
                base + out * length + UP * rise,
            ]
            w = 0.041 + 0.011 * self.lod
            if self.detail:
                path.insert(2, base + out * length * 0.83 + UP * rise * 0.67)
            self.ribbon(
                "sage" if i % 3 == 0 else "fleshy",
                path,
                [0.012] + [w] * (len(path) - 2) + [0.002],
                side,
            )

    def geranium(self):
        for s in (-1, 1):
            self.block(
                "stone", s * 0.417 - 0.023, s * 0.417 + 0.023, 0, 0.242, -0.16, 0.16
            )
            self.block(
                "stone", -0.394, 0.394, 0, 0.242, s * 0.137 - 0.023, s * 0.137 + 0.023
            )
            if self.detail:
                self.block(
                    "stone",
                    -0.449,
                    0.449,
                    0.205,
                    0.235,
                    s * 0.16 - 0.009,
                    s * 0.16 + 0.009,
                )
        self.block("soil", -0.395, 0.395, 0.035, 0.212, -0.115, 0.115)
        for j in range(3):
            root = np.array([0.25 * (j - 1), 0.207, 0])
            for i in range((15, 9, 5)[self.lod]):
                a = i * 2.4 + j
                tip = (
                    root
                    + radial(a) * self.detail_rng.uniform(0.095, 0.17)
                    + UP * self.detail_rng.uniform(0.09, 0.26)
                )
                self.ribbon(
                    "leaf", [root, tip], [0.087, 0.087], radial(a + math.pi / 2)
                )
            for i in range((4, 3, 2)[self.lod]):
                a = i * 2.4 + j
                p = root + radial(a) * 0.079 + UP * self.rng.uniform(0.205, 0.345)
                self.stem(root, p)
                for k in range(1 if self.far else 2):
                    self.ribbon(
                        "flower",
                        [p, p + UP * 0.126],
                        [0.059, 0.059],
                        radial(a + k * math.pi / 2),
                    )

    def ivy(self):
        for j in range(5):
            p = np.array([0.09 * (j - 2), 0, 0.014])
            for i in range(1, 14 - abs(j - 2) * 2):
                q = np.array(
                    [
                        0.31 * (j - 2) * math.sqrt(i / 10)
                        + 0.112 * math.sin(i * 0.72 + j)
                        + self.rng.uniform(-0.071, 0.071),
                        i * 0.174,
                        0.062 + self.rng.uniform(-0.023, 0.027),
                    ]
                )
                self.stem(p, q, 0.009, "bark")
                if i % 3 == 1:
                    self.stem(q, q + np.array([0.03, 0.05, -q[2]]), 0.006, "bark")
                for k in range((4, 2, 1)[self.lod]):
                    sign = (-1) ** (i + k)
                    anchor = p + (q - p) * (k + 0.2) / (4, 2, 1)[self.lod]
                    if anchor[1] < 0.24:
                        continue
                    size = min(
                        0.70 * anchor[1],
                        self.detail_rng.uniform(0.082, 0.142) * (1 + self.lod * 0.32),
                    )
                    self.ribbon(
                        "vine" if (j + i + k) % 4 else "leaf",
                        [
                            anchor,
                            anchor + np.array([sign * size, -size * 0.79, size * 0.45]),
                        ],
                        [size * 0.61] * 2,
                        np.array([0.63 * sign, 0.776, 0]),
                    )
                p = q

        for i, vertex in enumerate(self.parts[0]):
            self.parts[0][i] = (
                vertex[0],
                max(0, vertex[1]),
                max(0, vertex[2]),
                *vertex[3:],
            )

    def hedge(self):
        for x in (-0.48, 0, 0.48):
            self.lathe(
                "bark", x, 0, 0, [(0.038, 0), (0.021, 0.73)], (7, 5, 4)[self.lod]
            )
        first = len(self.parts[0])
        self.lathe(
            "moss",
            0,
            0,
            0,
            [(0.20, 0.16), (0.223, 0.74), (0.19, 0.83), (0.001, 0.83)],
            (16, 10, 6)[self.lod],
        )
        for i, (x, y, z, u, v, w, s, t) in enumerate(self.parts[0]):
            if i >= first:
                normal = np.array([u / 2.7, v, w])
                normal /= np.linalg.norm(normal)
                self.parts[0][i] = (x * 2.7, y, z, *normal, s, t)
        # Overlap sprays along the perimeter, with a separate crown.
        for i in range((198, 102, 48)[self.lod]):
            t = i * 2.4
            side = np.array([-2.7 * math.sin(t), 0, math.cos(t)])
            side /= np.linalg.norm(side)
            out = np.cross(UP, side)
            p = np.array(
                [
                    0.586 * math.cos(t),
                    self.rng.uniform(0.12, 0.715),
                    0.205 * math.sin(t),
                ]
            )
            if i % 5 == 0:
                p = np.array(
                    [self.rng.uniform(-0.54, 0.54), 0.73, self.rng.uniform(-0.13, 0.13)]
                )
            tip = (
                p
                + UP * self.rng.uniform(0.235, 0.34)
                + out * self.rng.uniform(0.068, 0.154)
            )
            self.ribbon("spray", [p, tip], [0.144 + self.lod * 0.038] * 2, side)

    def export(self, output):
        getattr(self, self.kind)()
        name = f"{self.kind}-{self.lod}"
        self.output = output
        self.save(name)
        path = output / f"{name}.glb"
        blob = path.read_bytes()
        size = struct.unpack_from("<I", blob, 12)[0]
        doc = json.loads(blob[20 : 20 + size])
        doc["materials"][0].update(
            name="Garden", doubleSided=True, alphaMode="MASK", alphaCutoff=0.45
        )
        header = json.dumps(doc, separators=(",", ":")).encode()
        header += b" " * (-len(header) % 4)
        tail = blob[20 + size :]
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


def generate(output=ROOT, seed=426):
    output.mkdir(parents=True, exist_ok=True)
    atlas(output)
    for kind in TYPES:
        for lod in range(3):
            Plant(kind, lod, seed).export(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed", type=int, default=426)
    parser.add_argument("--output", type=Path, default=ROOT)
    args = parser.parse_args()
    generate(args.output, args.seed)
