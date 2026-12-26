"""Shopfront attachments in metres. +Z faces out into the street."""

import argparse
import math
from pathlib import Path
from typing import ClassVar

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from art.technical.rivera.finishes.relief import refine
from art.technical.rivera.generate import SHOPS, Kit

ROOT = Path(__file__).resolve().parent
PARTS = ("canopy", "fascia", "blade")
PAINT = {
    "jade": ("16564e", 144, 51),
    "brick": ("923724", 156, 55),
    "patina": ("374540", 178, 92),
    "gold": ("dfae62", 112, 154),
    "canvas": ("21635d", 218, 0),
    "wine": ("ae422e", 212, 0),
    "linen": ("f6e0b5", 219, 0),
    "binding": ("e8c67d", 192, 0),
    "steel": ("afb6af", 122, 156),
    "rubber": ("252828", 213, 1),
    "thread": ("fff0cb", 214, 0),
    "dark": ("522e25", 137, 88),
}
RECTS = {k: (i % 4 * 256, 448 + i // 4 * 192, 256, 192) for i, k in enumerate(PAINT)}
RECTS.update(
    books=(0, 0, 1024, 152),
    coffee=(0, 152, 1024, 152),
    book=(0, 304, 144, 144),
    cup=(144, 304, 144, 144),
)
CREAM = "#fff0cb"


def graphic(key, img):
    pen = ImageDraw.Draw(img)
    if key in ("books", "coffee"):
        _, name, trade = next(s for s in SHOPS if s[0] == key)
        for label, cx, face, size in [
            (name, 299, "Serif", 93),
            (trade, 798, "Sans", 38),
        ]:
            font = ImageFont.truetype(
                f"/usr/share/fonts/truetype/dejavu/DejaVu{face}-Bold.ttf", size
            )
            pen.text((cx, 72), label, fill=CREAM, anchor="mm", font=font)
        pen.polygon([(588, 60), (597, 76), (588, 92), (579, 76)], fill="#dfb16e")
    elif key in ("book", "cup"):
        pen.rounded_rectangle((12, 12, 132, 132), radius=12, outline="#e5bd72", width=4)
        if key == "book":
            for side in (-1, 1):
                pen.polygon(
                    [
                        (72 + side * x, y)
                        for x, y in [
                            (4, 52),
                            (18, 45),
                            (40, 42),
                            (40, 91),
                            (18, 94),
                            (4, 101),
                        ]
                    ],
                    fill=CREAM,
                )
                pen.line(
                    [
                        (72 + side * x, y)
                        for x, y in [(2, 108), (20, 101), (47, 98), (47, 50)]
                    ],
                    fill=CREAM,
                    width=3,
                )
        else:
            pen.ellipse((79, 64, 115, 91), outline=CREAM, width=6)
            pen.rounded_rectangle((36, 61, 96, 99), radius=14, fill=CREAM)
            pen.rectangle((36, 61, 96, 74), fill=CREAM)
            pen.line((32, 105, 106, 105), fill=CREAM, width=5)
            for x in (51, 66, 81):
                pen.line(
                    [(x, 54), (x + 3, 47), (x - 2, 39), (x, 33)], fill=CREAM, width=4
                )


def atlas(output):
    rng = np.random.default_rng(422)
    maps = [Image.new("RGB", (1024, 1024)) for _ in range(2)]
    for key, (x, y, w, h) in RECTS.items():
        swatch = {
            "books": "jade",
            "book": "jade",
            "coffee": "brick",
            "cup": "brick",
        }.get(key, key)
        color, rough, metal = PAINT[swatch]
        tile = Image.new("RGB", (w, h), "#" + color)
        graphic(key, tile)
        v, u = np.mgrid[:h, :w] / np.array([h - 1, w - 1])[:, None, None]
        noise = rng.normal(size=v.shape)
        flow = np.array(
            Image.fromarray(rng.normal(size=(6, 44)).astype("f")).resize((w, h))
        )
        dirt = noise * 3 + flow * 2
        if rough > 190:
            dirt += np.sin(u * 410) * 4 + np.sin(v * 335) * 3 - 22 * v**7 + flow * 3
        edge = np.minimum.reduce([u, v, 1 - u, 1 - v])
        paint = np.array(tile) + dirt[:, :, None]
        if metal:
            paint[(edge < 0.074) & (noise + flow > 2.18)] = [166, 133, 92]
        surface = np.stack([u * 0, rough - dirt * 0.55, u * 0 + metal], axis=2)
        for img, values in zip(maps, (paint, surface), strict=True):
            img.paste(Image.fromarray(values.clip(0, 255).astype("B")), (x, y))
    refine(output, "awnings", Fitting.rects, *maps)
    for img, key in zip(maps, ("paint", "surface"), strict=True):
        img.quantize(224, dither=Image.Dither.NONE).save(output / f"{key}.png")


class Fitting(Kit):
    normal_scale = 0.72
    rects: ClassVar = RECTS

    def __init__(self, shop, lod, width):
        super().__init__()
        self.shop = shop
        self.books = shop == "books"
        self.paint = "jade" if self.books else "brick"
        self.near = lod == 0
        self.far = lod == 2
        self.half = width / 2
        self.end = self.half - 0.23

    def occlusion(self, a):
        return np.interp(a[:, 2], [0, 0.08, 0.17, 0.82], [0.54, 0.8, 0.97, 1])

    def rail(self, key, x, y, z, w, h, d, angle=0):
        start = len(self.parts[0])
        self.block(
            key, x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2
        )
        if angle:
            c, s = math.cos(angle), math.sin(angle)
            for j in range(start, len(self.parts[0])):
                a, b, t, u, v, r, i, k = self.parts[0][j]
                b -= y
                t -= z
                self.parts[0][j] = (
                    a,
                    y + c * b - s * t,
                    z + s * b + c * t,
                    u,
                    c * v - s * r,
                    s * v + c * r,
                    i,
                    k,
                )

    def fascia(self):
        e = self.end
        self.rail(self.paint, 0, 3.21, 0.064, 2 * e, 0.60, 0.128)
        self.block(self.shop, -1.80, 1.80, 2.962, 3.458, 0, 0.132, True)
        if not self.far:
            for y in (2.938, 3.482):
                self.rail("gold", 0, y, 0.137, 2 * e - 0.04, 0.014, 0.021)
            for s in (-1, 1):
                self.rail("gold", s * (e - 0.026), 3.21, 0.137, 0.014, 0.546, 0.021)
                if self.near:
                    for y in (2.978, 3.442):
                        self.rail(
                            "steel", s * (e - 0.054), y, 0.135, 0.018, 0.018, 0.014
                        )

    def blade(self):
        x = (self.half - 0.117) * (1 if self.books else -1)
        self.rail("patina", x, 3.175, 0.021, 0.126, 0.554, 0.042)
        for y in (3.005, 3.345):
            self.rail("patina", x, y, 0.18, 0.042, 0.047, 0.31)
            if self.near:
                self.rail("gold", x, y, 0.14, 0.054, 0.062, 0.035)
                for s in (-1, 1):
                    self.rail("steel", x + s * 0.044, y, 0.048, 0.017, 0.017, 0.015)
        self.rail("gold", x, 3.175, 0.56, 0.105, 0.55, 0.55)
        for s in (-1, 1):
            self.face(
                "book" if self.books else "cup",
                [
                    (x + s * 0.054, 3.175 + y, 0.56 - s * z)
                    for z, y in [
                        (-0.268, -0.268),
                        (0.268, -0.268),
                        (0.268, 0.268),
                        (-0.268, 0.268),
                    ]
                ],
            )
        if not self.far:
            self.rail(self.paint, x, 3.175, 0.56, 0.095, 0.562, 0.562)

    def canopy(self):
        e = self.end
        reach = 0.65 if self.books else 0.85
        self.rail("patina", 0, 2.837, 0.059, 2 * e + 0.037, 0.11, 0.118)
        self.rail("gold", 0, 2.643, reach - 0.032, 2 * e + 0.012, 0.044, 0.043)
        for s in (-1, 1):
            x = s * (e - 0.06)
            if not self.far:
                self.rail("patina", x, 2.742, 0.038, 0.063, 0.215, 0.076)
                self.rail("steel", x, 2.65, reach / 2, 0.029, 0.029, reach - 0.02, 0.07)
                self.rail("patina", x, 2.717, 0.269, 0.032, 0.032, 0.47, 0.33)
            if self.near:
                self.rail("rubber", x, 2.636, 0.5, 0.053, 0.048, 0.061)
                self.rail("gold", x, 2.636, 0.5, 0.062, 0.023, 0.03)
        count = 7 if self.books else 13
        steps = 5 if self.near else 2 if not self.far else 1
        for i in range(count):
            a, b = -e + 2 * e * i / count, -e + 2 * e * (i + 1) / count
            key = "canvas" if self.books else "wine" if i % 2 == 0 else "linen"
            for k in range(steps):

                def point(x, t):
                    return (
                        x,
                        2.883
                        - 0.206 * t
                        - (0.078 if self.books else 0.027) * math.sin(math.pi * t),
                        0.087 + (reach - 0.087) * t,
                    )

                t, u = k / steps, (k + 1) / steps
                quad = [point(a, u), point(b, u), point(b, t), point(a, t)]
                self.face(key, quad)
                self.face(key, quad[::-1])
            segments = 1 if self.books or self.far else 6 if self.near else 3
            for j in range(segments):

                def hem(q, a=a, b=b):
                    depth = (
                        0 if self.books or self.far else 0.058 * math.sin(math.pi * q)
                    )
                    return a + (b - a) * q, 2.505 - depth

                l, h = hem(j / segments)
                r, g = hem((j + 1) / segments)
                panel = [
                    (l, h, reach),
                    (r, g, reach),
                    (r, 2.677, reach),
                    (l, 2.677, reach),
                ]
                self.face(key, panel)
                self.face(key, panel[::-1])
                if not self.far:
                    self.face(
                        "binding",
                        [
                            (l, h + 0.009, reach + 0.002),
                            (r, g + 0.009, reach + 0.002),
                            (r, g + 0.024, reach + 0.002),
                            (l, h + 0.024, reach + 0.002),
                        ],
                    )
        if self.books and not self.far:
            self.rail("binding", 0, 2.625, reach + 0.003, 2 * e, 0.005, 0.003)


def generate(output=ROOT, width=5.4):
    if not 4.2 <= width <= 6.4:
        raise ValueError("Width outside 4.2–6.4 m")
    output.mkdir(parents=True, exist_ok=True)
    atlas(output)
    for shop, *_ in SHOPS:
        for lod in range(3):
            for part in PARTS:
                item = Fitting(shop, lod, width)
                item.output = output
                getattr(item, part)()
                item.save(f"{shop}-{part}-{lod}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--width", type=float, default=5.4)
    parser.add_argument("--output", type=Path, default=ROOT)
    args = parser.parse_args()
    generate(args.output, args.width)
