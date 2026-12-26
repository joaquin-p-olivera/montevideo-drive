"""Original overhead street props, in metres. Local X follows the curb."""

import argparse
import logging
import math
from pathlib import Path
from typing import ClassVar

import numpy as np
from art.technical.rivera.generate import Kit
from art.technical.rivera.roofs.roofs import Roof
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
TYPES = ("timber", "concrete", "service", "transformer", "phone", "span", "crossing")
COLORS = {
    "wood": "836048",
    "cement": "a9a397",
    "base": "776f60",
    "wire": "242531",
    "steel": "747976",
    "zinc": "bfc3bd",
    "oxide": "76452e",
    "ceramic": "81aba0",
    "oil": "687973",
    "edge": "455852",
    "box": "41494a",
    "lid": "636968",
    "warning": "e6b341",
    "black": "262528",
    "label": "e7dfc3",
    "copper": "985935",
}
# Cable centres relative to each support. Three phases, bundled line and phone.
LINES = (
    (9.24, -0.89, 0.31, 0.024),
    (9.24, -0.28, 0.33, 0.024),
    (9.24, 0.89, 0.31, 0.024),
    (7.91, -0.22, 0.4, 0.048),
    (6.72, 0.22, 0.54, 0.044),
)
CROSS = (6.46, 0.4, 0.042)


def atlas(output):
    rng = np.random.default_rng(437)
    paint = Image.new("RGB", (1024, 1024))
    orm = paint.copy()
    for key, (x, y, w, h) in Network.rects.items():
        tile = Image.new("RGB", (w, h), "#" + COLORS[key])
        pen = ImageDraw.Draw(tile)
        metal = key in ("oil", "edge", "steel", "zinc", "oxide", "copper")
        if key == "warning":
            pen.polygon([(128, 22), (236, 224), (20, 224)], outline="#27211d", width=12)
            pen.polygon(
                [
                    (130, 69),
                    (93, 146),
                    (128, 142),
                    (112, 202),
                    (164, 116),
                    (131, 121),
                    (158, 69),
                ],
                fill="#211d1c",
            )
        if key == "label":
            for i in range(46):
                a = 22 + i * 4.5
                pen.line((a, 45, a, 168), fill="#22231d", width=int(rng.integers(1, 5)))
            pen.rectangle((26, 184, 227, 202), fill="#343331")
        if metal or key == "cement":
            for _ in range(110):
                a, b = rng.integers(0, 256, 2)
                pen.ellipse(
                    (a, b, a + int(rng.integers(1, 6)), b + int(rng.integers(1, 9))),
                    fill="#805139" if metal else "#756b5f",
                )
        grain = rng.normal(0, 9 if key in ("cement", "base") else 3, (h, w))
        for dims, gain in [((14, 13), 6), ((3, 110), 17 if key == "wood" else 4)]:
            grain += np.asarray(
                Image.fromarray(rng.normal(0, gain, dims).astype("f")).resize(
                    (w, h), Image.Resampling.BICUBIC
                )
            )
        if key in ("wood", "cement", "base"):
            grain -= np.linspace(0, 1, h)[:, None] ** 8 * 62
        rgb = np.asarray(tile, dtype=float) + np.round(grain[:, :, None] / 6) * 6
        paint.paste(Image.fromarray(np.clip(rgb, 0, 255).astype("uint8")), (x, y))
        channels = np.zeros((h, w, 3), dtype="uint8")
        channels[:, :, 1] = np.clip(
            (80 if key == "ceramic" else 129 if metal else 208)
            + np.round(grain / 18) * 8,
            40,
            250,
        )
        channels[:, :, 2] = 153 if metal else 0
        orm.paste(Image.fromarray(channels), (x, y))
    for name, image in (("paint", paint), ("surface", orm)):
        image.convert("P", palette=Image.Palette.ADAPTIVE).save(output / f"{name}.png")


def path(length, height, offset, sag, steps, cross=False):
    t = np.linspace(0, 1, steps + 1)
    along = length * (t - 0.5)
    y = height - 4 * sag * t * (1 - t)
    side = np.full_like(t, offset)
    return np.stack((side, y, along) if cross else (along, y, side), axis=1)


class Network(Kit):
    rects: ClassVar = {
        k: (i % 4 * 256, i // 4 * 256, 256, 256) for i, k in enumerate(COLORS)
    }
    vessel = Roof.vessel
    beam = Roof.beam

    def __init__(self, kind, lod, length=10.8, crossing=14.4):
        super().__init__()
        self.lod = lod
        self.length = length
        self.n = (14, 10, 6)[lod]
        if kind in ("timber", "concrete"):
            self.support(kind == "timber")
        elif kind == "service":
            self.vessel("wood", [(0.152, 0), (0.099, 6.59)])
            if lod < 2:
                self.vessel("zinc", [(0.112, 6.48), (0.112, 6.61)], sides=8)
            if not lod:
                self.vessel("steel", [(0.136, 5.73), (0.136, 5.84)], sides=8)
        elif kind in ("span", "crossing"):
            self.wires(crossing if kind == "crossing" else length, kind == "crossing")
        else:
            getattr(self, kind)()

    def occlusion(self, a):
        return 0.68 + 0.32 * np.minimum(1, a[:, 1])

    def tube(self, points, width, axis, straight_ends=False):
        # Shared rings keep joints closed even when a bend lies on an LOD boundary.
        tangent = np.gradient(points, axis=0)
        if straight_ends:
            tangent[[0, -1], 1] = 0
        tangent /= np.linalg.norm(tangent, axis=1)[:, None]
        u = np.broadcast_to(axis, points.shape)
        v = np.cross(tangent, u)
        angles = np.arange((6, 4, 3)[self.lod]) * math.tau / (6, 4, 3)[self.lod]
        rings = [
            points + (u * math.cos(a) + v * math.sin(a)) * width * 0.5 for a in angles
        ]
        for i, b in enumerate(rings):
            a = rings[i - 1]
            for j in range(len(points) - 1):
                self.face("wire", [a[j], b[j], b[j + 1], a[j + 1]])

    def wires(self, length, cross):
        steps = (16, 8, 4)[self.lod]
        height, sag, w = CROSS
        for y, z, s, d in ((height, 0.19, sag, w),) if cross else LINES:
            points = path(length, y, z, s * length / 14.4, steps, cross)
            self.tube(
                points,
                d * (1, 1.14, 1.42)[self.lod],
                (1, 0, 0) if cross else (0, 0, 1),
                straight_ends=True,
            )

    def support(self, wood):
        if not wood:
            self.beam("wire", (0.19, 6.46, 0.21), (0.19, 6.72, 0.22), 0.034)
        if wood:
            self.vessel("wood", [(0.157, 0), (0.09, 9.06)])
            if self.lod < 2:
                self.vessel("steel", [(0.103, 8.98), (0.103, 9.09)])
        else:
            self.vessel("cement", [(0.19, 0), (0.11, 9.06)], sides=(8, 8, 6)[self.lod])
            if self.lod < 2:
                self.vessel("base", [(0.217, 0), (0.205, 0.46)], sides=8)
            if not self.lod:
                for y in np.arange(2.75, 8.5, 0.36):
                    r = 0.19 - 0.08 * y / 9.06
                    self.block(
                        "base", -0.031, 0.031, y, y + 0.061, r - 0.01, r + 0.002, True
                    )
        self.block("steel", -0.079, 0.079, 8.79, 8.93, -1.083, 1.083)
        for side in (-1, 1):
            self.beam("steel", (0, 8.27, side * 0.07), (0, 8.8, side * 0.77), 0.055)
        for _, z, _, _ in LINES[:3]:
            self.vessel("oxide", [(0.032, 8.93), (0.032, 9.04)], (0, 0, z), sides=6)
            shape = [(0.058, 9.02), (0.058, 9.247)]
            if not self.lod:
                shape = [
                    (0.05, 9.02),
                    (0.109, 9.05),
                    (0.109, 9.083),
                    (0.058, 9.096),
                    (0.09, 9.15),
                    (0.09, 9.18),
                    (0.049, 9.19),
                    (0.049, 9.247),
                ]
            self.vessel("ceramic", shape, (0, 0, z), sides=(8, 6, 4)[self.lod])
        for y, z, _, _ in LINES[3:]:
            self.block("steel", -0.052, 0.052, y - 0.05, y + 0.05, min(z, 0), max(z, 0))
            self.block(
                "black", -0.081, 0.081, y - 0.061, y + 0.061, z - 0.048, z + 0.048
            )
        if self.lod < 2:
            for y in [6.72, 7.91, 8.32]:
                r = 0.19 - 0.008 * y
                self.vessel("zinc", [(r, y - 0.03), (r, y + 0.03)], sides=8)
        if not self.lod:
            z = 0.15 if wood else 0.18
            self.block("steel", -0.073, 0.073, 1.48, 1.71, z - 0.03, z + 0.01)
            self.block("label", -0.061, 0.061, 1.52, 1.68, z + 0.01, z + 0.014, True)
            for side in (-1, 1):
                self.block(
                    "oxide",
                    -0.093,
                    0.093,
                    8.812,
                    8.89,
                    side * 0.76 - 0.036,
                    side * 0.76 + 0.036,
                )

    def transformer(self):
        for y in (7.14, 7.69):
            self.block("steel", -0.44, 0.44, y - 0.055, y + 0.055, 0.065, 0.34)
        self.vessel("oil", [(0.395, 7.01), (0.395, 7.91)], (0, 0, 0.69))
        self.vessel("edge", [(0.444, 7.91), (0.444, 7.99), (0.3, 8.025)], (0, 0, 0.69))
        for i, z in enumerate([0.43, 0.69, 0.95]):
            x = (i - 1) * 0.145
            self.vessel(
                "ceramic",
                [(0.06, 8.025), (0.06, 8.22)],
                (x, 0, z),
                sides=(8, 6, 4)[self.lod],
            )
            if self.lod < 2:
                self.beam("wire", (x, 8.22, z), (0.24, 8.52, z), 0.026)
                self.beam(
                    "wire",
                    (0.24, 8.52, z),
                    (
                        0.24,
                        9.24 - 4 * LINES[i][2] * 0.24 / 14.4 * (1 - 0.24 / self.length),
                        LINES[i][1],
                    ),
                    0.026,
                )
            if not self.lod:
                for y in (8.07, 8.14):
                    self.vessel(
                        "oxide", [(0.086, y), (0.063, y + 0.036)], (x, 0, z), sides=8
                    )
        if self.lod < 2:
            self.block("edge", -0.136, 0.136, 7.25, 7.58, 1.05, 1.096)
            self.block("warning", -0.12, 0.12, 7.28, 7.55, 1.096, 1.1, True)
            for side in (-1, 1):
                for z in np.linspace(0.5, 0.88, 7 if not self.lod else 3):
                    self.block(
                        "oil",
                        side * 0.41 - 0.107,
                        side * 0.41 + 0.107,
                        7.13,
                        7.82,
                        z - 0.018,
                        z + 0.018,
                    )
        if not self.lod:
            self.vessel("edge", [(0.413, 7.01), (0.413, 7.07)], (0, 0, 0.69))
            for x in (-0.29, 0.29):
                self.block("zinc", x - 0.02, x + 0.02, 7.14, 7.18, 0.12, 0.4)

    def phone(self):
        self.block("steel", -0.32, 0.32, 5.78, 5.9, 0.08, 0.21)
        self.block("box", -0.267, 0.267, 5.49, 6.18, 0.17, 0.407)
        self.block("lid", -0.25, 0.25, 5.51, 6.16, 0.407, 0.443)
        self.beam("wire", (0.157, 6.18, 0.248), (0.19, 6.46, 0.21), 0.034)
        self.block("steel", 0.076, 0.242, 6.395, 6.52, -0.21, 0.23)
        self.block("black", 0.14, 0.24, 6.4, 6.52, -0.05, 0.26)
        if self.lod < 2:
            self.block("label", -0.112, 0.092, 5.96, 6.067, 0.443, 0.445, True)
            for i in range(5):
                x = -0.183 + i * 0.09
                self.block("black", x - 0.025, x + 0.025, 5.422, 5.49, 0.28, 0.34)
            self.beam("steel", (-0.1, 5.74, 0.13), (-0.63, 5.74, 0.13), 0.042)
            for x, end in [(-0.291, -0.183), (-0.359, -0.093)]:
                self.beam("wire", (x, 5.43, 0.144), (end, 5.32, 0.31), 0.03)
                self.beam("wire", (end, 5.32, 0.31), (end, 5.43, 0.31), 0.03)
            a = np.linspace(
                0, math.tau * (2 if not self.lod else 1), 41 if not self.lod else 13
            )
            r = np.linspace(0.345, 0.277, len(a))
            self.tube(
                np.stack(
                    (
                        -0.636 + np.cos(a) * r,
                        5.43 + np.sin(a) * r,
                        np.full_like(a, 0.144),
                    ),
                    axis=1,
                ),
                0.036,
                (0, 0, 1),
            )
            if not self.lod:
                for y in (5.57, 5.69, 5.81):
                    self.block("box", -0.175, 0.175, y, y + 0.024, 0.443, 0.467)
                for y in (5.1, 5.73):
                    self.block("steel", -0.66, -0.612, y - 0.06, y + 0.06, 0.113, 0.17)
                for x in (-0.23, 0.23):
                    for y in (5.55, 6.11):
                        self.block(
                            "zinc", x - 0.01, x + 0.01, y, y + 0.021, 0.443, 0.46
                        )


def generate(output=ROOT, length=10.8, crossing=14.4):
    if not all(6 <= v <= 24 for v in (length, crossing)):
        raise ValueError("Expected a span between 6 and 24 metres")
    output.mkdir(parents=True, exist_ok=True)
    atlas(output)
    for kind in TYPES:
        for lod in range(3):
            model = Network(kind, lod, length, crossing)
            model.output = output
            model.save(f"{kind}-{lod}")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser()
    parser.add_argument("--length", type=float, default=10.8)
    parser.add_argument("--output", type=Path, default=ROOT)
    parser.add_argument("--crossing", type=float, default=14.4)
    args = parser.parse_args()
    generate(args.output, args.length, args.crossing)
