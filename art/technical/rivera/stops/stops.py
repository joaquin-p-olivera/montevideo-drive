"""Modular Rivera bus stops. Local +X faces traffic lanes and Z follows the curb."""

import math
from pathlib import Path
from typing import ClassVar

import numpy as np
from PIL import Image, ImageDraw

from art.technical.rivera.finishes.relief import refine
from art.technical.rivera.generate import Kit

ROOT = Path(__file__).resolve().parent
TYPES = ("pole", "timber", "metal")
PALETTE = {
    "oak": ("ac7547", 185, 0),
    "cedar": ("865336", 192, 0),
    "post": ("74452e", 201, 0),
    "edge": ("593825", 202, 0),
    "roof": ("437765", 158, 64),
    "seam": ("31564b", 135, 86),
    "zinc": ("a6adae", 128, 134),
    "iron": ("536066", 154, 117),
    "rim": ("c6cccb", 99, 181),
    "base": ("696b67", 189, 95),
    "seat": ("818e92", 158, 115),
    "seal": ("243235", 198, 0),
    "plate": ("204e86", 140, 10),
    "glass": ("9bc4cc", 67, 4),
    "white": ("e3e5d9", 160, 0),
    "blue": ("275784", 160, 22),
}


def atlas():
    rng = np.random.default_rng(417)
    y, x = np.mgrid[:256, :256] / 255
    maps = [Image.new("RGB", (1024, 1024)) for _ in range(2)]
    for i, (key, (rgb, rough, metal)) in enumerate(PALETTE.items()):
        grain = rng.normal(size=x.shape)
        flow = np.asarray(
            Image.fromarray(rng.normal(size=(7, 65)).astype("f")).resize((256, 256))
        )
        noise = grain * 4 + flow * 3
        if i < 4:
            u, v = (y, x) if key == "post" else (x, y)
            knots = np.exp(-((u - 0.35 - 0.11 * i) ** 2 * 310 + (v - 0.48) ** 2 * 27))
            rings = v * 190 + 4 * np.sin(u * 7 + v * 6) + knots * 24
            noise += (
                np.sin(rings) * 9 + np.sin(rings * 2.07) * 4 - 29 * knots + grain * 3
            )
        if key in ("post", "base", "roof", "zinc"):
            noise -= y**7 * (36 + flow * 12)
        if key == "glass":
            noise *= 0.12
        paint = np.array(list(bytes.fromhex(rgb))) + noise[:, :, None]
        if key in ("roof", "base", "iron"):
            edge = np.minimum.reduce([x, y, 1 - x, 1 - y])
            paint[grain + flow + np.maximum(0, 1 - edge * 10) * 2.7 > 3.92] = [
                128,
                79,
                47,
            ]
        img = Image.fromarray(paint.clip(0, 255).astype("B"))
        if key == "plate":
            pen = ImageDraw.Draw(img)
            white = "#f7f8ee"
            blue = "#214e82"
            pen.rounded_rectangle((11, 11, 245, 245), radius=12, outline=white, width=7)
            for a in (68, 160):
                pen.rounded_rectangle((a, 182, a + 28, 214), radius=6, fill=white)
            pen.rounded_rectangle((51, 44, 205, 196), radius=22, fill=white)
            pen.rounded_rectangle((91, 53, 165, 64), radius=4, fill=blue)
            pen.rounded_rectangle((64, 75, 192, 143), radius=8, fill=blue)
            for a in (71, 169):
                pen.ellipse((a, 159, a + 16, 175), fill=blue)
            pen.rectangle((104, 169, 152, 181), fill=blue)
        surface = np.stack([0 * x, rough - noise * 0.46, x * 0 + metal], axis=2)
        for dest, src in zip(
            maps, (img, Image.fromarray(surface.clip(0, 255).astype("B"))), strict=True
        ):
            dest.paste(src, (i % 4 * 256, i // 4 * 256))
    refine(ROOT, "stops", Stop.rects, *maps)
    for im, name in zip(maps, ("paint", "surface"), strict=True):
        im.quantize(192, dither=Image.Dither.NONE).save(ROOT / f"{name}.png")


class Stop(Kit):
    normal_scale = 0.72
    output = ROOT
    rects: ClassVar = {
        key: (i % 4 * 256, i // 4 * 256, 256, 256) for i, key in enumerate(PALETTE)
    }

    def __init__(self, lod):
        super().__init__()
        self.lod = lod
        self.near = lod == 0
        self.far = lod == 2

    def occlusion(self, a):
        return np.interp(
            a[:, 1],
            [0, 0.09, 0.47, 1.3, 2.15, 2.4, 2.7],
            [0.38, 0.68, 0.87, 1, 0.79, 1, 1],
        )

    def bar(self, key, x, y, z, w, h, d, angle=0):
        start = len(self.parts[0])
        self.block(
            key, x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2
        )
        if angle:
            c, s = math.cos(angle), math.sin(angle)
            for i in range(start, len(self.parts[0])):
                a, b, t, u, v, r, j, k = self.parts[0][i]
                a -= x
                b -= y
                self.parts[0][i] = (
                    x + c * a - s * b,
                    y + s * a + c * b,
                    t,
                    c * u - s * v,
                    s * u + c * v,
                    r,
                    j,
                    k,
                )

    def sign(self, x, z):
        n = (12, 8, 5)[self.lod]
        self.lathe("zinc", x, 0, z, [(0.042, 0), (0.032, 2.24)], n)
        if not self.far:
            self.lathe(
                "base",
                x,
                0,
                z,
                [
                    (0.079, 0),
                    (0.079, 0.057),
                    (0.052, 0.081),
                    (0.046, 0.29),
                    (0.04, 0.31),
                ],
                n,
            )
            self.lathe(
                "iron", x, 2.14, z, [(0.047, 0), (0.047, 0.065), (0.032, 0.076)], n
            )
        self.bar("rim", x, 2.45, z, 0.4, 0.51, 0.07)
        for side in (-1, 1):
            self.face(
                "plate",
                [
                    (x + side * u, y, z + side * 0.036)
                    for u, y in [
                        (-0.196, 2.2),
                        (0.196, 2.2),
                        (0.196, 2.70),
                        (-0.196, 2.70),
                    ]
                ],
            )
            if self.near:
                for y in (2.215, 2.685):
                    self.bar("rim", x, y, z + side * 0.037, 0.014, 0.014, 0.004)

    def bench(self, wood):
        x, length = (-0.5, 2.8) if wood else (-0.35, 1.8)
        count = (5 if wood else 7) if self.near else (3 if not self.far else 1)
        pitch = 0.4 / count
        for i in range(count):
            mat = ("oak" if i % 2 else "cedar") if wood else "seat"
            self.bar(
                mat, x - 0.2 + pitch * (i + 0.5), 0.46, 0, pitch - 0.008, 0.054, length
            )
        for s in (-1, 1):
            z = s * (length / 2 - 0.21)
            mat = "post" if wood else "iron"
            self.bar(mat, x, 0.22, z, 0.13, 0.44, 0.09)
            if not self.far:
                self.bar("base", x, 0.023, z, 0.29, 0.046, 0.14)
                self.bar(mat, x, 0.414, z, 0.402, 0.054, 0.08)
                if self.near:
                    for dx in (-0.105, 0.105):
                        self.lathe(
                            "rim",
                            x + dx,
                            0.045,
                            z,
                            [(0.013, 0), (0.013, 0.014), (0.001, 0.014)],
                            6,
                        )

    def timber(self):
        for s in (-1, 1):
            for t in (-1, 1):
                x, z = s * 0.75, t * 1.6
                self.bar("post", x, 1.18, z, 0.106, 2.36, 0.106)
                if not self.far:
                    self.bar("base", x, 0.072, z, 0.124, 0.144, 0.124)
                    self.bar(
                        "cedar",
                        s * 0.548,
                        2.03,
                        z,
                        0.56,
                        0.074,
                        0.078,
                        -s * math.pi / 4,
                    )
                if self.near:
                    for y in (0.084, 0.59, 1.13, 2.22):
                        self.bar("rim", x + s * 0.056, y, z, 0.009, 0.029, 0.029)
            for i in range(3):
                self.bar(
                    "oak" if i % 2 else "cedar",
                    0,
                    0.6 + i * 0.27,
                    s * 1.60,
                    1.4,
                    0.159,
                    0.05,
                )
            self.bar("edge", 0, 2.225, s * 1.6, 1.96, 0.109, 0.117)
            if not self.far:
                self.bar("cedar", 0, 2.45, s * 1.6, 0.082, 0.41, 0.088)
                for t in (-1, 1):
                    self.bar(
                        "edge",
                        t * 0.46,
                        2.42,
                        s * 1.6,
                        0.98,
                        0.074,
                        0.10,
                        -t * math.atan(0.42),
                    )
            self.bar("edge", s * 0.75, 2.303, 0, 0.12, 0.096, 3.62)
            a = -s * math.atan(0.42)
            self.bar("roof", s * 0.5, 2.48, 0, math.hypot(1, 0.42), 0.046, 3.70, a)
            if self.near:
                for z in np.linspace(-1.8, 1.8, 21):
                    self.bar("seam", s * 0.5, 2.509, z, 1.08, 0.018, 0.025, a)
            if not self.far:
                for t in (-1, 1):
                    self.bar("seam", s * 0.5, 2.462, t * 1.843, 1.09, 0.09, 0.032, a)
        self.bar("seam", 0, 2.715, 0, 0.103, 0.058, 3.73)
        for i in range(6):
            self.bar(
                "oak" if i % 2 else "cedar",
                -0.75,
                0.45 + i * 0.27,
                0,
                0.052,
                0.16,
                3.10,
            )
        self.bench(True)
        self.sign(1, 2.1)

    def metal(self):
        for z in (-1.7, -0.55, 0.55, 1.7):
            outer = abs(z) > 1
            size = 0.088 if outer else 0.046
            self.bar("iron", -0.6, 1.19, z, size, 2.38, size)
            if outer and not self.far:
                self.bar("base", -0.60, 0.043, z, 0.185, 0.086, 0.19)
                self.bar("zinc", -0.29, 2.152, z, 0.736, 0.056, 0.08, 0.56)
                self.bar("iron", 0.05, 2.35, z, 1.52, 0.088, 0.084)
                if self.near:
                    self.bar("rim", -0.55, 1.964, z, 0.022, 0.058, 0.055)
        for y in (0.14, 2.32):
            self.bar("iron", -0.6, y, 0, 0.07, 0.079, 3.48)
        self.bar("zinc", 0.05, 2.419, 0, 1.55, 0.085, 3.80)
        self.bar("iron", 0.823, 2.412, 0, 0.059, 0.122, 3.82)
        self.bar("blue", 0.854, 2.42, 0, 0.008, 0.049, 3.79)
        if not self.far:
            for s in (-1, 1):
                self.bar("rim", 0.05, 2.42, 1.9 * s, 1.59, 0.108, 0.037)
            for z in (-1.12, 0, 1.12):
                self.bar("zinc", -0.553, 1.15, z, 0.046, 0.035, 1.066)
            if self.near:
                for z in np.linspace(-1.7, 1.7, 11):
                    self.bar("rim", 0.05, 2.468, z, 1.49, 0.017, 0.027)
                for z in np.linspace(-1.52, 1.52, 18):
                    self.bar("white", -0.596, 1.424, z, 0.012, 0.044, 0.116)
        # One visible side per direction. Avoid a second full transparent box.
        for s in (-1, 1):
            self.face(
                "glass",
                [
                    (-0.6, y, s * z)
                    for z, y in [
                        (1.66, 0.17),
                        (-1.66, 0.17),
                        (-1.66, 2.30),
                        (1.66, 2.30),
                    ]
                ],
            )
        self.bench(False)
        self.sign(1, -2.3)


def main():
    atlas()
    for name in TYPES:
        for lod in range(3):
            stop = Stop(lod)
            if name == "pole":
                stop.sign(0, 0)
            elif name == "timber":
                stop.timber()
            else:
                stop.metal()
            stop.save(f"{name}-{lod}")


if __name__ == "__main__":
    main()
