"""Modular Rivera paving in metres. Local +Z runs from wall to street."""

import logging
import math
from pathlib import Path
from typing import ClassVar

import numpy as np
from PIL import Image, ImageDraw

from art.technical.rivera.finishes.relief import refine
from art.technical.rivera.generate import Kit

ROOT = Path(__file__).resolve().parent
TYPES = ("plain", "patch", "post", "ramp", "drive", "turn")
COLORS = [
    (177, 163, 145),
    (164, 154, 140),
    (180, 171, 153),
    (166, 151, 132),
    (170, 155, 139),
    (179, 163, 142),
    (170, 162, 146),
    (157, 147, 132),
    (147, 144, 134),
    (183, 179, 163),
    (127, 122, 113),
    (207, 160, 67),
    (130, 122, 110),
    (154, 147, 131),
    (180, 171, 154),
    (163, 152, 137),
]


def atlas():
    rng = np.random.default_rng(392)
    maps = [Image.new("RGB", (1024, 1024)) for _ in range(2)]
    y, x = (np.mgrid[:256, :256] - 7) / 242
    edge = np.minimum.reduce([x, 1 - x, y, 1 - y])
    for i, rgb in enumerate(COLORS):
        noise = rng.normal(size=x.shape)
        wash = np.asarray(
            Image.fromarray(rng.normal(size=(9, 9)).astype("f")).resize((256, 256))
        )
        wear = noise * 13 + wash * 5
        wear += np.where(noise > 1.6, 40, 0) - np.where(noise < -1.6, 49, 0)
        if i < 8 or i == 15:
            # Four ribs in each direction, with dirt in the channels.
            n = 8 if i == 15 else 4
            groove = np.minimum(
                abs((x * n + 0.5) % 1 - 0.5), abs((y * n + 0.5) % 1 - 0.5)
            )
            wear -= np.where(groove < 0.023, 49, 0)
            wear += np.where((groove >= 0.023) & (groove < 0.045), 16, 0)
            if i == 15:
                wear -= np.where((abs(x - 0.5) < 0.006) | (abs(y - 0.5) < 0.006), 41, 0)
        if i in (4, 5, 6):
            mask = Image.new("L", (256, 256))
            draw = ImageDraw.Draw(mask)
            path = [
                (int(245 - 7 * j + 11 * math.sin(j) + rng.normal() * 4), j * 9)
                for j in range(30)
            ]
            draw.line(path, fill=116, width=3)
            draw.line(
                [path[12], (123, 117), (117, 132), (82, 140), (75, 159), (0, 171)],
                fill=86,
                width=2,
            )
            draw.polygon([(0, 0), (54, 0), (47, 21), (20, 38), (0, 66)], fill=77)
            wear -= np.asarray(mask)
        if i == 11:
            radius = np.hypot((x * 5) % 1 - 0.5, (y * 5) % 1 - 0.5)
            wear += np.where(radius < 0.235, 26, 0) - np.where(
                abs(radius - 0.24) < 0.035, 52, 0
            )
        if i == 12:
            # Mortar darkened at the edge of the 196 mm pole sleeve.
            radius = np.hypot(x - 0.5, y - 0.5)
            wear -= np.exp(-np.maximum(radius - 0.163, 0) * 24) * (88 + wash * 15)
        if i in (9, 13, 14):
            wear -= np.where((x < 0.004) | (x > 0.996), 96, 0)
            wear -= 21 * np.maximum(wash, 0) * (1 - y) ** 3
        if i == 13:
            wear -= 48 * np.maximum(wash, 0) * y**4
        if i < 9 or i in (11, 15):
            wear -= np.where(edge < 0.012, 57, 0) + np.maximum(0, 1 - edge * 10) * 16
        color = rgb + wear[:, :, None]
        mr = np.stack([x * 0, 190 - wear * 0.48, x * 0], axis=2)
        for img, data in zip(maps, (color, mr), strict=True):
            img.paste(
                Image.fromarray(data.clip(0, 255).astype("B")),
                (256 * (i % 4), 256 * (i // 4)),
            )
    refine(ROOT, "sidewalks", Walk.rects, *maps)
    for img, name in zip(maps, ("paint", "surface"), strict=True):
        img.quantize(160, dither=Image.Dither.NONE).save(ROOT / f"{name}.png")


class Walk(Kit):
    normal_scale = 0.72
    output = ROOT
    rects: ClassVar = {i: (256 * (i % 4), 256 * (i // 4), 256, 256) for i in range(16)}

    def __init__(self, kind, lod):
        super().__init__()
        self.kind = kind
        self.lod = lod
        self.turn = kind == "turn"
        self.cols = 16 if self.turn else 12

    def occlusion(self, a):
        x, y, z = a[:, :3].T
        d = np.hypot(x, z) if self.turn else z
        return np.interp(d, [0, 0.3, 2.8, 3, 3.15], [0.73, 1, 1, 0.88, 1]) * np.interp(
            y, [-0.15, -0.07, 0], [0.61, 0.93, 1]
        )

    def point(self, u, v, offset=0):
        # One grid interval is 30 cm. The turn uses angular intervals instead.
        if self.turn:
            theta = math.pi * 0.5 * u / self.cols
            return (0.3 * v * math.sin(theta), offset, 0.3 * v * math.cos(theta))
        x = 0.3 * (u - 6)
        drop = 0
        if self.kind in ("drive", "ramp"):
            start, half = (6, 4) if self.kind == "drive" else (4, 2)
            along = min(1, max(0, (half + 2 - abs(u - 6)) / 2))
            across = min(1, max(0, (v - start) / (10 - start)))
            drop = 0.14 * along * across
        return (x, offset - drop, 0.3 * v)

    def tile(self, u, v, key, size=1):
        def square(pad, h):
            a, b = u + pad, u + size - pad
            c, d = v + pad, v + size - pad
            return [self.point(i, j, h) for i, j in ((a, d), (b, d), (b, c), (a, c))]

        outer = square(0, 0)
        if self.lod or key in (8, 12):
            self.face(key, outer)
            return
        # Match boundary elevations at every joint even on the ramp wings.
        lift = 0.0035 + 0.0015 * math.sin(13 * u + v * 7)
        inner = square(0.016, lift)
        self.face(key, inner)
        for i in range(4):
            self.face(10, [outer[i - 1], outer[i], inner[i], inner[i - 1]])

    def paving(self):
        if self.turn:
            # Fan centre split into convex quads, with no zero-area triangles.
            for u in range(0, self.cols, 2):
                self.face(
                    8,
                    [
                        self.point(u, 1),
                        self.point(u + 1, 1),
                        self.point(u + 2, 1),
                        (0, 0, 0),
                    ],
                )
        for v in range(int(self.turn), 10):
            for u in range(self.cols):
                if self.kind == "post" and 5 <= u < 7 and 7 <= v < 9:
                    if (u, v) == (5, 7):
                        self.tile(u, v, 12, 2)
                    continue
                if self.kind == "patch" and 2 <= u < 6 and 4 <= v < 6:
                    if v == 4 and u % 2 == 0:
                        self.tile(u, v, 8, 2)
                    continue
                # Keep full cells around the pad and curved perimeter.
                near_pad = self.kind == "post" and 4 <= u < 8 and v >= 6
                if self.lod == 2 and not self.turn and not near_pad:
                    if u % 2 == 0 and v % 2 == 0:
                        key = 15
                        if self.kind == "drive" and v >= 6:
                            key = 8
                        if self.kind == "ramp" and 4 <= u < 8 and v == 8:
                            key = 11
                        self.tile(u, v, key, 2)
                    continue
                key = (17 * u + 7 * v + u * v) % 4
                if self.kind == "patch" and (u, v) in ((6, 5), (1, 4), (4, 6)):
                    key = 4 + (u + v) % 3
                if self.kind == "ramp" and 4 <= u < 8 and v >= 8:
                    key = 11
                if self.kind == "drive" and v >= 6:
                    key = 8
                self.tile(u, v, key)

    def curb(self):
        for i in range(self.cols):

            def profile(u):
                p = self.point(u, 10)
                # The roadway stays at -15 cm even where the curb drops.
                foot = self.point(u, 10.5)
                top = [p, self.point(u, 10.42), self.point(u, 10.5, -0.008)]
                return [*top, (foot[0], -0.15, foot[2])]

            left, right = profile(i), profile(i + 1)
            for j in range(1, len(left)):
                key = 13 if j == len(left) - 1 else (14 if j == 2 else 9)
                self.face(
                    key,
                    [left[j], right[j], right[j - 1], left[j - 1]],
                    ((i % 4) / 4, (i % 4 + 1) / 4),
                )


def main():
    logging.basicConfig(level=logging.INFO)
    atlas()
    for kind in TYPES:
        for lod in range(3):
            mesh = Walk(kind, lod)
            mesh.paving()
            mesh.curb()
            mesh.save(f"{kind}-{lod}")


if __name__ == "__main__":
    main()
