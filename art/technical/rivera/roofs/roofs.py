"""Modular roof fittings. Y up, Z towards the street, dimensions in metres."""

import itertools
import logging
import math
from pathlib import Path
from typing import ClassVar

import numpy as np
from art.technical.rivera.generate import Kit
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
TYPES = (
    "tank",
    "cistern",
    "aerial",
    "dish",
    "flue",
    "access",
    "parapet",
    "pv",
    "heater",
)
COLORS = {
    "plastic": "272931",
    "rim": "383d45",
    "steel": "929a9a",
    "zinc": "c8cbc6",
    "cast": "99978b",
    "stucco": "dbcca9",
    "base": "827a6d",
    "cap": "d2c9b6",
    "door": "466e66",
    "brick": "ac6245",
    "soot": "3c3431",
    "panel": "1e3656",
    "rust": "925236",
    "tube": "263e55",
    "white": "e4e2d7",
    "pipe": "48675b",
}


def atlas(output):
    rng = np.random.default_rng(433)
    paint = Image.new("RGB", (1024, 1024))
    orm = paint.copy()
    for key, (x, y, w, h) in Roof.rects.items():
        tile = Image.new("RGB", (w, h), "#" + COLORS[key])
        d = ImageDraw.Draw(tile)
        if key == "brick":
            d.rectangle((0, 0, 255, 255), fill="#b9a995")
            for row in range(14):
                for col in range(-1, 5):
                    a = 7 + (col + 0.5 * (row % 2)) * 60.5
                    b = 7 + row * 17.3
                    v = int(rng.integers(-20, 18))
                    d.rectangle(
                        (a + 1, b + 1, a + 59, b + 16), fill=(161 + v, 83 + v, 57 + v)
                    )
                    d.line((a + 1, b + 1, a + 59, b + 1), fill="#733d32")
        if key == "panel":
            for i in range(7):
                a = 7 + 40.33 * i
                d.line((a, 0, a, 255), fill="#889ba9", width=2)
                for j in range(3):
                    d.line((a + j * 13.44, 0, a + j * 13.44, 255), fill="#617790")
            for i in range(11):
                b = 7 + i * 24.2
                d.line((0, b, 255, b), fill="#96a2ad")
        if key == "door":
            for a in range(8, 250, 22):
                d.line((a, 0, a, 256), fill="#294741", width=2)
                d.line((a + 2, 0, a + 2, 256), fill="#66857b")
        metal = key in ("zinc", "steel", "pipe", "door")
        masonry = key in ("stucco", "cast", "base", "brick", "cap")
        grain = rng.normal(0, 8 if masonry else 2, (h, w))
        for scale in (9, 36):
            grain += np.asarray(
                Image.fromarray(
                    rng.normal(0, 6 if masonry else 2, (scale, scale)).astype("f")
                ).resize((w, h), Image.Resampling.BICUBIC)
            )
        if masonry or key == "door":
            wet = np.linspace(0, 1, h)[:, None]
            streak = np.asarray(
                Image.fromarray(rng.uniform(0.25, 1.5, (1, 48)).astype("f")).resize(
                    (w, 1)
                )
            )
            grain -= streak * (wet**5 * 50 + (1 - wet) ** 9 * 28)
        if key in ("door", "steel", "pipe"):
            for _ in range(85):
                a, b = rng.integers(0, 256, 2)
                d.ellipse((a, b, a + 4, b + int(rng.integers(2, 10))), fill="#854e34")
        rgb = np.asarray(tile, dtype=float) + np.round(grain[:, :, None] / 5) * 5
        paint.paste(Image.fromarray(np.clip(rgb, 0, 255).astype("uint8")), (x, y))
        values = np.zeros((h, w, 3), dtype="uint8")
        rough = 209 if masonry else 70 if key in ("tube", "panel") else 132
        values[:, :, 1] = np.clip(rough + np.round(grain / 16) * 10, 40, 250)
        values[:, :, 2] = 165 if metal else 0
        orm.paste(Image.fromarray(values), (x, y))
    for name, image in (("paint", paint), ("surface", orm)):
        image.convert("P", palette=Image.Palette.ADAPTIVE).save(output / f"{name}.png")


class Roof(Kit):
    rects: ClassVar = {
        k: (i % 4 * 256, i // 4 * 256, 256, 256) for i, k in enumerate(COLORS)
    }

    def __init__(self, kind, lod):
        super().__init__()
        self.lod = lod
        self.n = (24, 14, 8)[lod]
        getattr(self, kind)()

    def occlusion(self, a):
        return 0.67 + 0.33 * np.minimum(1, a[:, 1] * 2.5)

    def beam(self, key, start, end, w, depth=None):
        a, b = np.array(start), np.array(end)
        v = b - a
        v = v / np.linalg.norm(v)
        u = np.cross(v, [1, 0, 0] if abs(v[0]) < 0.9 else [0, 1, 0])
        u /= np.linalg.norm(u)
        r = np.cross(v, u) * (depth or w) * 0.5
        u *= w * 0.5
        ring = [u + r, -u + r, -u - r, u - r]
        for i, p in enumerate(ring):
            q = ring[(i + 1) % 4]
            self.face(key, [a + p, a + q, b + q, b + p])
        if self.lod != 2:
            self.face(key, [a + p for p in reversed(ring)])
            self.face(key, [b + p for p in ring])

    def vessel(self, key, profile, origin=(0, 0, 0), axis=(0, 1, 0), sides=None):
        n = sides or self.n
        v = np.array(axis, dtype=float)
        v /= np.linalg.norm(v)
        u = np.cross(v, [0, 0, 1] if abs(v[2]) < 0.9 else [0, 1, 0])
        u /= np.linalg.norm(u)
        r = np.cross(u, v)

        def point(i, p):
            radius, t = p
            a = math.tau * i / n
            return origin + v * t + radius * (u * math.sin(a) + r * math.cos(a))

        for i in range(n):
            for a, b in itertools.pairwise(profile):
                self.face(
                    key, [point(i, a), point(i + 1, a), point(i + 1, b), point(i, b)]
                )
        for k, s in ((0, -1), (-1, 1)):
            for i in range(0, n, 2):
                self.face(
                    key,
                    [
                        origin + v * profile[k][1],
                        *[point(s * j, profile[k]) for j in (i, i + 1, i + 2)],
                    ],
                )

    def plinth(self):
        self.block("base", -0.77, 0.77, 0, 0.16, -0.77, 0.77)

    def tank(self):
        self.plinth()
        shape = [(0.56, 0.16), (0.64, 0.26)]
        if not self.lod:
            for h in (0.4, 0.68, 0.96):
                shape.extend(
                    [(0.64, h), (0.67, h + 0.025), (0.67, h + 0.074), (0.64, h + 0.095)]
                )
        shape.extend([(0.64, 1.21), (0.56, 1.32), (0.29, 1.41)])
        self.vessel("plastic", shape)
        self.vessel("rim", [(0.31, 1.41), (0.31, 1.49)], sides=(16, 10, 6)[self.lod])
        if self.lod < 2:
            self.beam("pipe", (0.54, 0.39, 0), (0.73, 0.39, 0), 0.06)
            self.beam("pipe", (0.73, 0.42, 0), (0.73, 0.16, 0), 0.06)
        if not self.lod:
            for x in (-0.16, 0, 0.16):
                self.block("plastic", x - 0.014, x + 0.014, 1.49, 1.51, -0.21, 0.21)

    def cistern(self):
        self.plinth()
        for x in (-0.49, 0.49):
            self.block("base", x - 0.105, x + 0.105, 0.16, 0.88, -0.56, 0.56)
        self.vessel("cast", [(0.72, 0.88), (0.72, 2.02)])
        self.vessel("cap", [(0.77, 2.02), (0.77, 2.12), (0.32, 2.17)])
        if self.lod < 2:
            self.vessel("steel", [(0.27, 2.17), (0.27, 2.23)], sides=10)
            self.beam("pipe", (0, 0.16, 0.39), (0, 0.88, 0.39), 0.082)
        if not self.lod:
            for x in (-0.18, 0.18):
                self.beam("steel", (x, 0.16, 0.75), (x, 2.39, 0.75), 0.032)
                self.beam("steel", (x, 2.39, 0.75), (x, 2.15, 0.22), 0.032)
            for i in range(8):
                y = 0.36 + i * 0.258
                self.beam("steel", (-0.18, y, 0.75), (0.18, y, 0.75), 0.024)

    def mast(self, h):
        self.block("base", -0.26, 0.26, 0, 0.16, -0.26, 0.26)
        self.beam("steel", (0, 0.16, 0), (0, h, 0), 0.061)
        if not self.lod:
            for x in [-0.2, 0.2]:
                self.beam("rust", (x, 0.16, 0.15), (0, 0.58, 0), 0.03)

    def aerial(self):
        self.mast(2.64)
        self.beam("steel", (-0.71, 2.61, 0), (1.03, 2.61, 0), 0.04)
        for i in range(0, 9, (1, 2, 4)[self.lod]):
            x = -0.65 + i * 0.2
            d = 0.52 - 0.028 * i
            self.beam("zinc", (x, 2.63, -d), (x, 2.63, d), 0.023 + 0.008 * self.lod)
        if not self.lod:
            self.block("soot", -0.26, -0.11, 2.54, 2.63, -0.072, 0.072)
            self.beam("soot", (-0.19, 2.57, 0), (-0.04, 2.18, 0), 0.019)
            self.beam("soot", (-0.04, 2.18, 0), (-0.04, 0.16, 0), 0.019)

    def dish(self):
        self.mast(1.04)
        shape = [
            (0.08, -0.055),
            (0.27, -0.005),
            (0.46, 0.113),
            (0.46, 0.142),
            (0.27, 0.038),
            (0.08, 0),
        ]
        self.vessel(
            "white",
            shape if self.lod < 2 else [shape[j] for j in (0, 2, 3, 5)],
            (0, 1.03, 0.055),
            (0, 0.57, 0.82),
        )
        self.beam("steel", (0, 0.77, 0.09), (0, 0.92, 0.62), 0.04)
        self.beam("steel", (0, 0.92, 0.62), (0, 1.29, 0.49), 0.033)
        if self.lod < 2:
            self.vessel(
                "rim", [(0.06, 0), (0.06, 0.14)], (0, 1.24, 0.41), (0, 0.57, 0.82), 8
            )

    def flue(self):
        self.block("brick", -0.33, 0.33, 0, 1.51, -0.31, 0.31)
        self.block("soot", -0.354, 0.354, 1.51, 1.58, -0.33, 0.33)
        for x in [-0.28, 0.28]:
            if self.lod == 2:
                self.block("brick", x - 0.05, x + 0.05, 1.58, 1.86, -0.29, 0.29)
                continue
            for z in [-0.24, 0.24]:
                self.block("brick", x - 0.05, x + 0.05, 1.58, 1.86, z - 0.05, z + 0.05)
        self.block("cap", -0.41, 0.41, 1.86, 1.96, -0.39, 0.39)
        if self.lod < 2:
            self.block("base", -0.404, 0.404, 0, 0.16, -0.38, 0.38)
        if not self.lod:
            self.block("cast", -0.37, 0.37, 1.44, 1.51, -0.35, 0.35)

    def access(self):
        self.block("stucco", -1.28, 1.28, 0, 2.52, -1.05, 0.93)
        self.block("cap", -1.41, 1.41, 2.52, 2.67, -1.18, 1.17)
        self.block("soot", -0.99, 0.07, 0, 2.17, 0.93, 1.01)
        self.block("door", -0.94, 0.02, 0.04, 2.12, 1.01, 1.034)
        self.block("soot", 0.39, 1.04, 1.46, 1.95, 0.93, 0.96)
        if self.lod < 2:
            for l, r in [(-1.28, -0.99), (0.07, 1.28)]:
                self.block("base", l, r, 0, 0.24, 0.93, 0.974)
            self.block("base", -0.99, 0.07, 0, 0.05, 1.01, 1.28)
            self.block("cap", -1.11, 0.2, 2.21, 2.29, 0.93, 1.32)
            for i in range(5):
                y = 1.49 + 0.094 * i
                self.block("steel", 0.4, 1.03, y, y + 0.048, 0.96, 1.024)
        if not self.lod:
            self.block("steel", -0.16, -0.09, 0.88, 1.12, 1.034, 1.06)
            self.block("zinc", -0.29, -0.1, 1.02, 1.05, 1.06, 1.1)
            self.block("pipe", 1.08, 1.16, 0, 2.52, -1.15, -1.05)
            for y in (0.32, 2.28):
                self.block("rust", 1.065, 1.175, y, y + 0.04, -1.165, -1.05)

    def parapet(self):
        self.block(
            "stucco", -0.9, 0.9, 0, 0.56 if self.lod == 2 else 0.49, -0.082, 0.082
        )
        if self.lod < 2:
            self.block("cap", -0.9, 0.9, 0.49, 0.56, -0.1, 0.1)
        if not self.lod:
            self.block("base", -0.9, 0.9, 0, 0.085, -0.093, 0.093)

    def collector(self, thermal):
        for x in (-0.65, 0.65):
            self.beam("steel", (x, 0.03, -0.54), (x, 0.03, 0.54), 0.06)
            self.beam(
                "steel", (x, 0.06, -0.49), (x, 1.07 if thermal else 0.95, -0.49), 0.055
            )
            self.beam("steel", (x, 0.06, 0.48), (x, 0.28, 0.48), 0.05)
            if not self.lod:
                self.beam("steel", (x, 0.1, 0.28), (x, 0.76, -0.49), 0.037)
        self.beam("zinc", (0, 0.2, 0.62), (0, 0.98, -0.55), 0.082, 1.65)
        if thermal and not self.lod:
            for i in range(14):
                x = (i - 6.5) * 0.11
                self.vessel(
                    "tube",
                    [(0.048, 0), (0.048, 1.39)],
                    (x, 0.27, 0.66),
                    (0, 0.78, -1.17),
                    8,
                )
        else:
            self.beam(
                "tube" if thermal else "panel",
                (0, 0.256, 0.625),
                (0, 1.002, -0.494),
                0.017,
                1.55,
            )
        if thermal:
            self.vessel(
                "white",
                [(0.19, 0), (0.21, 0.05), (0.21, 1.69), (0.19, 1.74)],
                (-0.87, 1.16, -0.49),
                (1, 0, 0),
                sides=(16, 10, 6)[self.lod],
            )
            if self.lod < 2:
                for x in (-0.69, 0.69):
                    self.vessel(
                        "steel",
                        [(0.217, 0), (0.217, 0.04)],
                        (x, 1.16, -0.49),
                        (1, 0, 0),
                        (16, 10)[self.lod],
                    )

    def pv(self):
        self.collector(False)

    def heater(self):
        self.collector(True)


def generate(output=ROOT):
    output.mkdir(parents=True, exist_ok=True)
    atlas(output)
    for kind in TYPES:
        for lod in range(3):
            model = Roof(kind, lod)
            model.output = output
            model.save(f"{kind}-{lod}")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    generate()
