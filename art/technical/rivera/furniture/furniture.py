"""Small street furniture with common metric ground pivots and an opaque atlas."""

import logging
import math
from pathlib import Path
from typing import ClassVar

import numpy as np
from PIL import Image, ImageDraw

from art.technical.rivera.generate import Kit
from art.technical.rivera.roofs.roofs import Roof

ROOT = Path(__file__).resolve().parent
TYPES = ("bench", "bollard", "stone", "rack", "planter", "rail")
COLORS = {
    "cedar": "ad693a",
    "oak": "945431",
    "honey": "b97643",
    "grain": "94522c",
    "iron": "294742",
    "steel": "798582",
    "silver": "c2c5be",
    "black": "343a3e",
    "stone": "b3a99a",
    "foot": "807569",
    "earth": "594636",
    "rim": "c7bba3",
    "leaf": "517245",
    "sage": "91a65f",
    "bike": "226089",
    "band": "f3ca57",
}


def atlas(output):
    rng = np.random.default_rng(443)
    paint = Image.new("RGB", (1024, 1024))
    orm = paint.copy()
    for i, (key, color) in enumerate(COLORS.items()):
        x, y, w, h = Fixture.rects[key]
        tile = Image.new("RGB", (w, h), "#" + color)
        d = ImageDraw.Draw(tile)
        wood = i < 4
        metal = 4 <= i < 8
        if wood:
            for _ in range(53):
                a, b = rng.integers(0, 256, 2)
                d.line(
                    (a, b, a + int(rng.integers(10, 174)), b + 1),
                    fill="#784526",
                    width=2,
                )
            d.ellipse((71, 109, 114, 125), outline="#74452c", width=3)
            d.ellipse((81, 114, 105, 120), fill="#723e28")
        if metal or 8 <= i <= 11:
            for _ in range(140):
                a, b = rng.integers(0, 256, 2)
                d.ellipse(
                    (a, b, a + int(rng.integers(1, 7)), b + 3),
                    fill="#905637" if metal else "#73695c",
                )
        if key == "bike":
            d.rounded_rectangle((8, 8, 247, 247), 25, outline="white", width=6)
            for a in (65, 191):
                d.ellipse((a - 41, 114, a + 41, 196), outline="white", width=9)
            d.line(
                [
                    (65, 155),
                    (94, 100),
                    (126, 155),
                    (65, 155),
                    (94, 100),
                    (162, 100),
                    (126, 155),
                ],
                fill="white",
                width=9,
            )
            d.line([(191, 155), (153, 72), (183, 72)], fill="white", width=10)
            d.line([(94, 100), (85, 80)], fill="white", width=9)
            d.line([(68, 80), (104, 80)], fill="white", width=10)
        noise = rng.normal(0, 12 if 8 <= i <= 11 else 4, (h, w))
        for dims, gain in [
            ((9, 8), 6),
            ((140, 4) if wood else (53, 49), 15 if wood else 5),
        ]:
            noise += np.asarray(
                Image.fromarray(rng.normal(0, gain, dims).astype("f")).resize(
                    (w, h), Image.Resampling.BICUBIC
                )
            )
        if key in ("stone", "foot"):
            noise -= np.linspace(0, 1, h)[:, None] ** 6 * 51
        rgb = np.asarray(tile, dtype=float) + np.round(noise[:, :, None] / 6) * 6
        paint.paste(Image.fromarray(np.clip(rgb, 0, 255).astype("uint8")), (x, y))
        channels = np.zeros((h, w, 3), dtype="uint8")
        channels[:, :, 1] = np.clip(
            (126 if metal else 202) + np.round(noise / 16) * 9, 60, 250
        )
        channels[:, :, 2] = 158 if metal else 0
        orm.paste(Image.fromarray(channels), (x, y))
    for name, image in (("paint", paint), ("surface", orm)):
        image.convert("P", palette=Image.Palette.ADAPTIVE).save(output / f"{name}.png")


class Fixture(Kit):
    rects: ClassVar = {
        k: (i % 4 * 256, i // 4 * 256, 256, 256) for i, k in enumerate(COLORS)
    }
    vessel = Roof.vessel
    beam = Roof.beam

    def __init__(self, kind, lod):
        super().__init__()
        self.lod = lod
        self.n = (16, 10, 6)[lod]
        getattr(self, kind)()

    def occlusion(self, a):
        return 0.61 + 0.39 * np.minimum(1, a[:, 1] * 4.4)

    def arch(self, key, x, y, z, half, radius, thickness, start=0.016):
        # Sweep a circular tube around a rounded inverted U in the XY plane.
        steps = (5, 3, 1)[self.lod]
        rings = []
        for side in (-1, 1):
            angles = np.linspace(0, math.pi / 2, steps + 1)
            arc = [
                (
                    x + side * (half - radius + radius * math.cos(a)),
                    y - radius + radius * math.sin(a),
                    side * math.cos(a),
                    math.sin(a),
                )
                for a in angles
            ]
            path = [(x + side * half, start, side, 0), *arc]
            rings.extend(path if side < 0 else reversed(path))

        def point(r, i):
            px, py, nx, ny = r
            a = math.tau * i / sides
            return (
                px + nx * thickness * math.cos(a),
                py + ny * thickness * math.cos(a),
                z + thickness * math.sin(a),
            )

        sides = (8, 6, 4)[self.lod]
        for j, r in enumerate(rings[1:]):
            for i in range(sides):
                self.face(
                    key,
                    [
                        point(rings[j], i),
                        point(rings[j], i + 1),
                        point(r, i + 1),
                        point(r, i),
                    ],
                )

    def foot(self, x, z):
        self.vessel(
            "black", [(0.092, 0), (0.092, 0.018)], (x, 0, z), sides=(10, 8, 6)[self.lod]
        )
        if not self.lod:
            for dx in (-0.051, 0.051):
                for dz in (-0.044, 0.044):
                    self.block(
                        "silver",
                        x + dx - 0.009,
                        x + dx + 0.009,
                        0.018,
                        0.03,
                        z + dz - 0.009,
                        z + dz + 0.009,
                    )

    def slat(self, key, l, r, b, t, back, front):
        if self.lod:
            self.block(key, l, r, b, t, back, front)
            return
        # Five millimetre chamfers along the timber grain.
        d = 0.005
        outline = [
            (b, back + d),
            (b, front - d),
            (b + d, front),
            (t - d, front),
            (t, front - d),
            (t, back + d),
            (t - d, back),
            (b + d, back),
        ]
        for i, q in enumerate(outline):
            p = outline[i - 1]
            self.face(key, [(l, *p), (r, *p), (r, *q), (l, *q)])
        for x, sign in ((l, 1), (r, -1)):
            for i in range(0, 8, 2):
                self.face(
                    key,
                    [
                        (x, (b + t) / 2, (front + back) / 2),
                        *[(x, *outline[(sign * j) % 8]) for j in (i, i + 1, i + 2)],
                    ],
                )

    def bench(self):
        for i in range(5 if self.lod < 2 else 2):
            w = 0.098 if self.lod < 2 else 0.253
            z = -0.19 + i * 0.105 if self.lod < 2 else -0.115 + i * 0.262
            self.slat(
                ("cedar", "oak", "honey", "grain")[i % 4],
                -0.85,
                0.85,
                0.425,
                0.465,
                z - w / 2,
                z + w / 2,
            )
        for i in range(3 if self.lod < 2 else 2):
            h = 0.103 if self.lod < 2 else 0.16
            y = 0.541 + i * (h + 0.012)
            z = -0.24 - (y - 0.49) * 0.19
            self.slat(
                ("honey", "cedar", "oak")[i], -0.85, 0.85, y, y + h, z - 0.02, z + 0.02
            )
            if not self.lod:
                for x in (-0.666, 0.666):
                    self.vessel(
                        "silver",
                        [(0.011, 0), (0.011, 0.007)],
                        (x, y + h / 2, z + 0.02),
                        (0, 0, 1),
                        6,
                    )
        for x in (-0.666, 0.666):
            self.beam("iron", (x, 0.394, -0.28), (x, 0.394, 0.264), 0.066)
            self.beam("iron", (x, 0.394, -0.247), (x, 0.87, -0.34), 0.058)
            for s in (-1, 1):
                self.beam("iron", (x, 0.016, s * 0.232), (x, 0.397, s * 0.132), 0.065)
                self.block(
                    "iron",
                    x - 0.068,
                    x + 0.068,
                    0,
                    0.023,
                    s * 0.232 - 0.06,
                    s * 0.232 + 0.06,
                )
            if self.lod < 2:
                self.beam("iron", (x, 0.62, -0.28), (x, 0.62, 0.167), 0.046)
                self.beam("iron", (x, 0.62, 0.167), (x, 0.46, 0.167), 0.046)
                self.block("oak", x - 0.039, x + 0.039, 0.643, 0.673, -0.203, 0.202)
                self.beam("iron", (x, 0.164, -0.19), (x, 0.164, 0.19), 0.041)
            if not self.lod:
                for z in (-0.19, 0.02, 0.23):
                    self.vessel(
                        "steel", [(0.011, 0.465), (0.011, 0.472)], (x, 0, z), sides=6
                    )
        if self.lod < 2:
            self.beam("iron", (-0.666, 0.37, 0), (0.666, 0.37, 0), 0.064)
        # Match furniture.js: long axis Z, seated person faces +X.
        self.parts[0] = [
            (z, y, -x, nz, ny, -nx, u, v) for x, y, z, nx, ny, nz, u, v in self.parts[0]
        ]

    def bollard(self):
        self.foot(0, 0)
        profile = [(0.074, 0.018), (0.074, 0.12), (0.059, 0.158), (0.059, 0.741)]
        if not self.lod:
            profile.extend([(0.067, 0.757), (0.067, 0.774), (0.059, 0.78)])
        self.vessel("black", profile)
        self.vessel("band", [(0.061, profile[-1][1]), (0.061, 0.844)])
        self.vessel(
            "black", [(0.065, 0.844), (0.068, 0.892), (0.047, 0.925), (0.018, 0.934)]
        )

    def stone(self):
        self.vessel("foot", [(0.173, 0), (0.173, 0.071)])
        profile = [
            (0.212, 0.071),
            (0.24, 0.16),
            (0.229, 0.31),
            (0.18, 0.415),
            (0.08, 0.453),
        ]
        if self.lod == 2:
            profile = [profile[i] for i in (0, 1, 3, 4)]
        self.vessel("stone", profile)
        if not self.lod:
            self.vessel("steel", [(0.234, 0.276), (0.235, 0.294)])

    def rack(self):
        self.arch("steel", 0, 0.86, 0, 0.39, 0.135, 0.027)
        for x in (-0.39, 0.39):
            self.foot(x, 0)
        self.beam("steel", (-0.39, 0.506, 0), (0.39, 0.506, 0), 0.034)
        self.block("bike", -0.113, 0.113, 0.468, 0.694, -0.021, 0.021)

    def rail(self):
        self.arch("iron", 0, 0.985, 0, 0.887, 0.082, 0.031)
        for x in (-0.887, 0.887):
            self.foot(x, 0)
        self.beam("iron", (-0.887, 0.189, 0), (0.887, 0.189, 0), 0.046)
        for s in (-1, 1):
            self.beam(
                "iron",
                (-0.867, 0.572 - s * 0.37, s * 0.014),
                (0.867, 0.572 + s * 0.37, s * 0.014),
                0.028,
            )
        if self.lod < 2:
            self.vessel(
                "iron", [(0.094, 0), (0.094, 0.085)], (0, 0.572, -0.0425), (0, 0, 1), 10
            )
            self.vessel(
                "band", [(0.054, 0), (0.054, 0.008)], (0, 0.572, 0.043), (0, 0, 1), 8
            )

    def planter(self):
        self.vessel("foot", [(0.286, 0), (0.286, 0.078)])
        self.vessel("stone", [(0.306, 0.078), (0.39, 0.505)])
        self.vessel("rim", [(0.406, 0.505), (0.406, 0.573), (0.363, 0.59)])
        self.vessel("earth", [(0.343, 0.59), (0.343, 0.594)])
        rng = np.random.default_rng(443)
        for i in range((34, 17, 9)[self.lod]):
            angle = i * 2.4
            u = np.array([math.cos(angle), 0, math.sin(angle)])
            side = np.array([-u[2], 0, u[0]])
            length = rng.uniform(0.18, 0.44)
            rise = 0.54 - 0.78 * length + rng.uniform(-0.09, 0.09)

            def pt(t, w=0, u=u, side=side, length=length, rise=rise):
                return (
                    u * (0.035 + t * length)
                    + side * w
                    + np.array(
                        [
                            0,
                            0.59
                            + rise * t
                            + 0.10 * math.sin(t * math.pi)
                            - 0.37 * abs(w),
                            0,
                        ]
                    )
                )

            key = "sage" if i % 3 == 0 else "leaf"
            steps = (3, 2, 1)[self.lod]
            for j in range(steps):
                a, b = j / steps, (j + 1) / steps
                for s in (-1, 1):
                    quad = [
                        pt(a),
                        pt(b),
                        pt(b, s * (0.057 - 0.052 * b * b)),
                        pt(a, s * (0.057 - 0.052 * a * a)),
                    ]
                    self.face(key, quad)
                    self.face(key, quad[::-1])


def generate(output=ROOT):
    output.mkdir(parents=True, exist_ok=True)
    atlas(output)
    for kind in TYPES:
        for lod in range(3):
            fixture = Fixture(kind, lod)
            fixture.output = output
            fixture.save(f"{kind}-{lod}")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    generate()
