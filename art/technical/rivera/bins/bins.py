"""Curbside galvanized containers and post-mounted litter bins for Rivera."""

import json
import logging
import math
from pathlib import Path
from typing import ClassVar

import numpy as np
from PIL import Image, ImageDraw

from art.technical.rivera.generate import Kit

ROOT = Path(__file__).resolve().parent
TYPES = ("clean", "steel", "marked", "basket", "worn")
# Albedo, roughness and metalness. Atlas cells have a seven-pixel inset.
PALETTE = {
    "zinc": ("929598", 150, 94),
    "used": ("858988", 177, 69),
    "lid": ("acb0ad", 141, 107),
    "frame": ("454e51", 169, 114),
    "rubber": ("242827", 215, 0),
    "rim": ("bbc0b9", 92, 163),
    "guard": ("eee8d8", 91, 35),
    "sign": ("e8e4d6", 158, 3),
    "green": ("31634c", 153, 58),
    "chipped": ("3b6951", 184, 40),
    "dark": ("161c1d", 210, 0),
    "handle": ("ddb04f", 134, 42),
    "tag": ("858988", 179, 62),
    "scrape": ("9c9d98", 190, 68),
    "slot": ("31634c", 168, 53),
    "pedal": ("656c68", 153, 126),
}


def paint_marks(key, base):
    image = Image.fromarray(base)
    pen = ImageDraw.Draw(image)
    red = (191, 46, 35)
    if key == "guard":
        for y in range(-36, 270, 80):
            pen.polygon([(0, y), (256, y - 23), (256, y + 17), (0, y + 40)], fill=red)
    if key == "sign":
        pen.ellipse((20, 20, 236, 236), outline=red, width=19)
        pen.line([(172, 79), (92, 79), (92, 177), (172, 177)], fill="#242726", width=16)
        pen.line([(95, 128), (164, 128)], fill="#242726", width=15)
        pen.line([(56, 58), (200, 198)], fill=red, width=18)
    if key == "tag":
        # Original freehand paint strokes, no lettering or brand artwork.
        for path in [
            [
                (32, 165),
                (66, 95),
                (57, 174),
                (103, 82),
                (76, 184),
                (44, 190),
                (130, 134),
            ],
            [
                (109, 118),
                (153, 91),
                (114, 164),
                (162, 146),
                (169, 100),
                (187, 147),
                (203, 91),
            ],
            [(64, 201), (129, 180), (216, 158)],
        ]:
            pen.line(path, fill="#243234", width=9, joint="curve")
            pen.line(path, fill="#b6cfc1", width=3, joint="curve")
        for x, y in ((77, 184), (112, 163), (187, 147)):
            pen.line([(x, y), (x - 1, y + 19)], fill="#263434", width=2)
    return np.asarray(image, dtype=float)


def atlas():
    rng = np.random.default_rng(405)
    y, x = (np.mgrid[:256, :256] - 7) / 242
    maps = [Image.new("RGB", (1024, 1024)) for _ in range(2)]
    for i, (key, (rgb, rough, metal)) in enumerate(PALETTE.items()):
        grain = rng.normal(size=x.shape)
        flow = np.asarray(
            Image.fromarray(rng.normal(size=(6, 77)).astype("f")).resize((256, 256))
        )
        dirt = grain * 5 + flow * 4 - 29 * y**9
        edge = np.minimum.reduce([x, 1 - x, y, 1 - y])
        if key in ("zinc", "used", "scrape", "tag", "lid"):
            dirt += grain * 6 + np.sin((x + y) * 92) * 2
            dirt -= np.maximum(flow, 0) * 19 * (1 - y) ** 3
        if key == "slot":
            dirt -= np.where(((x * 2) % 1 < 0.29) & (y > 0.12) & (y < 0.86), 44, 0)
        if key == "pedal":
            dirt += np.where(
                ((x * 15 + y * 5) % 1 < 0.2) | ((x * 15 - y * 5) % 1 < 0.2), 32, 0
            )
        base = np.full((256, 256, 3), list(bytes.fromhex(rgb)), dtype="B")
        color = paint_marks(key, base) + dirt[:, :, None]
        chipped = key in ("used", "scrape", "tag", "chipped")
        if chipped:
            damage = (
                flow * 0.65 + grain * 0.4 + 1.95 * np.maximum(0, 1 - edge * 8)
            ) > 1.97
            color[damage] = [130, 79, 45]
            color[damage & (grain > 0.54)] = [179, 167, 144]
            for _ in range(55):
                a, b = rng.uniform(0, 1, 2)
                color[(abs(y - b + 0.23 * (x - a)) < 0.003) & (abs(x - a) < 0.042)] = [
                    178,
                    171,
                    152,
                ]
        mr = np.stack([x * 0, rough - 0.4 * dirt, x * 0 + metal], axis=2)
        for img, data in zip(maps, (color, mr), strict=True):
            img.paste(
                Image.fromarray(data.clip(0, 255).astype("B")),
                (256 * (i % 4), 256 * (i // 4)),
            )
    for img, name in zip(maps, ("paint", "surface"), strict=True):
        img.quantize(192, dither=Image.Dither.NONE).save(ROOT / f"{name}.png")


PRESS = Path(__file__).with_name("press.json")


class Fixture(Kit):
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
            [0, 0.18, 0.28, 0.9, 1.15, 1.22, 1.48],
            [0.42, 0.56, 0.82, 1, 0.74, 0.92, 1],
        )

    def axle(self, key, x, y, z, length, r, sides):
        # Revolve about Y, then rotate positions and normals onto X.
        start = len(self.parts[0])
        half = length / 2
        self.lathe(
            key, 0, 0, 0, [(0.001, -half), (r, -half), (r, half), (0.001, half)], sides
        )
        for i in range(start, len(self.parts[0])):
            a, b, c, u, v, w, s, t = self.parts[0][i]
            self.parts[0][i] = (x + b, y - a, z + c, v, -u, w, s, t)

    def cover(self, x, width, r, key, caps=False):
        n = (16, 10, 6)[self.lod]
        a, b = x - width / 2, x + width / 2

        def arc(u, t):
            return (u, 1.21 + 0.45 * r * math.sin(t), r * math.cos(t))

        for i in range(n):
            t = i * math.pi / n
            end = (i + 1) * math.pi / n
            self.face(key, [arc(a, t), arc(b, t), arc(b, end), arc(a, end)], (0, 1))
            # Carry one texture across the full arc.
            top = self.rects[key][1] + 7
            for j in range(-4, 0):
                v = (top + 242 * (i + int(j >= -2)) / n) / 1024
                self.parts[0][j] = (*self.parts[0][j][:-1], v)
        if caps:
            for u in (a, b):
                for i in range(0, n, 2):
                    pts = [
                        (u, 1.21, 0),
                        *(arc(u, (i + j) * math.pi / n) for j in range(3)),
                    ]
                    self.face("lid", pts if u == a else pts[::-1])

    def shell(self, marked):
        # Eight-sided tapered hopper with pressed ribs and a shallow dent.
        def ring(y, w, d):
            return [
                (x, y, z)
                for x, z in (
                    (-w + 0.11, d),
                    (w - 0.11, d),
                    (w, d - 0.11),
                    (w, -d + 0.11),
                    (w - 0.11, -d),
                    (-w + 0.11, -d),
                    (-w, -d + 0.11),
                    (-w, d - 0.11),
                )
            ]

        lower, upper = ring(0.185, 0.852, 0.522), ring(1.16, 0.89, 0.564)
        metal = "used" if marked else "zinc"
        for j in range(8):
            i = (j + 1) % 8
            if marked and j in (0, 4):
                self.face("tag", [lower[j], lower[i], upper[i], upper[j]])
            elif marked and j in (2, 6) and self.near:
                corners = [lower[j], lower[i], upper[i], upper[j]]
                center = np.mean(corners, axis=0)
                center[0] *= 0.94
                inner = [0.30 * np.array(p) + 0.70 * center for p in corners]
                self.face(metal, inner)
                for m in range(4):
                    self.face(
                        metal, [corners[m - 1], corners[m], inner[m], inner[m - 1]]
                    )
            else:
                self.face(metal, [lower[j], lower[i], upper[i], upper[j]])

    def folded_shell(self):
        vertices, faces = json.loads(PRESS.read_text())
        for face in faces:
            points = [vertices[i] for i in face]
            self.face("zinc", points)
            # Preserve the original zinc tile on each diagonal corner.
            nx, _, nz = self.parts[0][-1][3:6]
            if abs(abs(nx) - abs(nz)) < 0.01:
                continue
            # Full-width U on the four folded ribs, with a common texel
            # grid for adjoining faces. Preserve the atlas gutter.
            for i in range(-4, 0):
                x, y, z, *_ = self.parts[0][i]
                if abs(nz) > abs(nx):
                    u = 249 if x * nz > 0 else 7
                else:
                    u = 128 - math.copysign(1, nx) * 8 * round(15 * z / 0.454)
                v = 248 - 8 * round(30 * (y - 0.185) / 0.975)
                self.parts[0][i] = (*self.parts[0][i][:6], u / 1024, v / 1024)

    def container(self, kind):
        pressed = kind == "steel" and not self.far
        clean = kind == "clean"
        marked = kind == "marked"
        box = self.block
        metal = "used" if marked else "zinc"
        if clean:
            # Straight galvanized body and folded ribs from street-container.js.
            box("lid", -0.89, 0.89, 0.17, 1.19, -0.565, 0.565)
        else:
            if pressed:
                self.folded_shell()
            else:
                self.shell(marked)
        box("frame", -0.92, 0.92, 0.11, 0.2, -0.59, 0.59)
        box("frame", -0.925, 0.925, 1.14, 1.21, -0.595, 0.595)
        self.cover(0, 1.81, 0.59, "scrape" if marked else "lid", True)
        for side in (-1, 1):
            if not self.far:
                self.cover(side * 0.69, 0.035, 0.605, "zinc" if clean else "frame")
                self.axle(
                    "frame", side * 0.913, 1.14, 0, 0.054, 0.101, 12 if self.near else 8
                )
                box(
                    "frame",
                    side * 0.894 - 0.018,
                    side * 0.894 + 0.018,
                    0.21,
                    1.06,
                    -0.055,
                    0.055,
                )
                if self.near:
                    self.axle("rim", side * 0.936, 1.14, 0, 0.008, 0.059, 10)
            for end in (-1, 1):
                x, z = 0.836 * end, 0.52 * side
                box(metal, x - 0.073, x + 0.073, 0.27, 1.158, z - 0.077, z + 0.077)
                self.face(
                    "guard",
                    [
                        (x - 0.062 * side, 0.38, 0.6 * side),
                        (x + 0.062 * side, 0.38, 0.6 * side),
                        (x + 0.062 * side, 1.105, 0.6 * side),
                        (x - 0.062 * side, 1.105, 0.6 * side),
                    ],
                )
                self.face(
                    "guard",
                    [
                        (0.912 * end, 0.38, z + 0.062 * end),
                        (0.912 * end, 0.38, z - 0.062 * end),
                        (0.912 * end, 1.105, z - 0.062 * end),
                        (0.912 * end, 1.105, z + 0.062 * end),
                    ],
                )
                if self.far:
                    box(
                        "rubber",
                        x * 0.86 - 0.05,
                        x * 0.86 + 0.05,
                        0,
                        0.115,
                        z * 0.86 - 0.07,
                        z * 0.86 + 0.07,
                    )
                else:
                    self.axle(
                        "rubber",
                        end * 0.72,
                        0.084,
                        side * 0.45,
                        0.086,
                        0.084,
                        12 if self.near else 8,
                    )
                    if self.near:
                        self.axle("rim", end * 0.72, 0.084, side * 0.45, 0.09, 0.042, 8)
                        box(
                            "frame",
                            end * 0.72 - 0.051,
                            end * 0.72 + 0.051,
                            0.075,
                            0.153,
                            side * 0.45 - 0.026,
                            side * 0.45 + 0.026,
                        )
            if not self.far:
                if clean:
                    for y in (0.32, 0.53, 0.74, 0.95):
                        z = side * 0.572
                        box(
                            "zinc",
                            -0.78,
                            0.78,
                            y - 0.0175,
                            y + 0.0175,
                            z - 0.014,
                            z + 0.014,
                        )
                        x = side * 0.893
                        box(
                            "zinc",
                            x - 0.012,
                            x + 0.012,
                            y - 0.0175,
                            y + 0.0175,
                            -0.45,
                            0.45,
                        )
                    z = side * 0.588
                    box("zinc", -0.905, 0.905, 1.194, 1.24, z - 0.0175, z + 0.0175)
                elif not pressed:
                    for i in range(1, 5):
                        y = 0.185 + 0.975 * i / 5
                        z = side * (0.522 + 0.042 * i / 5)
                        box(
                            metal,
                            -0.765,
                            0.765,
                            y - 0.016,
                            y + 0.016,
                            z - 0.018,
                            z + 0.018,
                        )
                for x in (-0.34, 0.34):
                    box(
                        "frame",
                        x - 0.018,
                        x + 0.018,
                        0.208,
                        0.274,
                        min(0.51 * side, 0.616 * side),
                        max(0.51 * side, 0.616 * side),
                    )
                for x in (-0.65, 0.65):
                    self.axle("frame", x, 1.212, side * 0.581, 0.17, 0.038, 8)
                box(
                    "pedal",
                    -0.41,
                    0.41,
                    0.24,
                    0.274,
                    0.612 * side - 0.028,
                    0.612 * side + 0.028,
                )
                if self.near and not clean:
                    for x in (-0.18, 0.18):
                        box(
                            "frame",
                            x - 0.015,
                            x + 0.015,
                            1.217,
                            1.277,
                            side * 0.561 - 0.032,
                            side * 0.561 + 0.032,
                        )
                    self.axle("handle", 0, 1.276, side * 0.582, 0.405, 0.018, 8)
            x = (0.43 if clean else 0.475) * side
            box(
                "frame",
                x - 0.159,
                x + 0.159,
                0.756,
                1.074,
                0.558 * side - 0.028,
                0.558 * side + 0.028,
            )
            self.face(
                "sign",
                [
                    (x - 0.15 * side, 0.765, side * 0.588),
                    (x + 0.15 * side, 0.765, side * 0.588),
                    (x + 0.15 * side, 1.065, side * 0.588),
                    (x - 0.15 * side, 1.065, side * 0.588),
                ],
            )

        if clean:
            # Sample the middle of the zinc and lid swatches, avoiding edge grime.
            for i, vertex in enumerate(self.parts[0]):
                u, v = vertex[-2:]
                if v < 0.25 and (u < 0.25 or 0.5 < u < 0.75):
                    self.parts[0][i] = (*vertex[:-1], 0.125 + (v - 0.125) * 0.50)

    def basket(self, worn):
        n = (24, 12, 8)[self.lod]
        paint = "chipped" if worn else "green"
        self.lathe(
            "frame",
            0,
            0,
            -0.25,
            [(0.072, 0), (0.072, 0.026), (0.03, 0.042), (0.03, 0.925), (0.001, 0.925)],
            n // 2,
        )
        self.lathe(
            "dark",
            0,
            0,
            0,
            [
                (0.001, 0.175),
                (0.182, 0.175),
                (0.203, 0.884),
                (0.19, 0.891),
                (0.184, 0.743),
                (0.001, 0.743),
            ],
            n,
        )
        self.lathe(paint, 0, 0, 0, [(0.184, 0.175), (0.2, 0.192), (0.2, 0.268)], n)
        self.lathe(
            paint,
            0,
            0,
            0,
            [
                (0.215, 0.795),
                (0.22, 0.897),
                (0.213, 0.925),
                (0.185, 0.925),
                (0.181, 0.899),
                (0.184, 0.74),
            ],
            n,
        )
        for i in range(n):
            a = math.tau * i / n
            b = math.tau * (i + (0.84 if self.near else 1)) / n

            def point(t, y):
                r = 0.2 + 0.015 * (y - 0.264) / 0.535
                return (math.sin(t) * r, y, math.cos(t) * r)

            self.face(
                paint if self.near else "slot",
                [point(a, 0.263), point(b, 0.263), point(b, 0.8), point(a, 0.8)],
            )
        if self.far:
            self.block("frame", -0.04, 0.04, 0.72, 0.8, -0.27, -0.18)
        else:
            for y in (0.27, 0.79):
                self.lathe(
                    "rim",
                    0,
                    y,
                    0,
                    [
                        (0.20 if y < 0.5 else 0.215, -0.009),
                        (0.205 if y < 0.5 else 0.22, 0),
                        (0.20 if y < 0.5 else 0.215, 0.009),
                    ],
                    n,
                )
                self.block("frame", -0.043, 0.043, y - 0.044, y + 0.044, -0.283, -0.187)
            if self.near:
                for i in range(8):
                    a = math.tau * i / 8
                    x, z = 0.219 * math.sin(a), 0.219 * math.cos(a)
                    self.block(
                        "rim", x - 0.006, x + 0.006, 0.843, 0.855, z - 0.006, z + 0.006
                    )

    def build(self, kind):
        if kind in ("basket", "worn"):
            self.basket(kind == "worn")
        else:
            self.container(kind)


def main():
    logging.basicConfig(level=logging.INFO)
    atlas()
    for kind in TYPES:
        for lod in range(3):
            mesh = Fixture(lod)
            mesh.build(kind)
            mesh.save(f"{kind}-{lod}")


if __name__ == "__main__":
    main()
