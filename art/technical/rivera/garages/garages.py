"""Original Rivera garage bays. +Z toward the street, dimensions in metres."""

import itertools
import logging
import math
from pathlib import Path
from typing import ClassVar

import numpy as np
from PIL import Image

from art.technical.rivera.finishes.relief import refine
from art.technical.rivera.generate import Kit

ROOT = Path(__file__).resolve().parent
STYLES = ("shutter", "wood", "gate", "open")
# Albedo, roughness, metalness.
FINISH = {
    "lime": ("d9c7ab", 202, 0),
    "plinth": ("746960", 184, 0),
    "concrete": ("aca497", 194, 0),
    "iron": ("233e40", 113, 118),
    "oak": ("ad6336", 138, 0),
    "cedar": ("934728", 147, 0),
    "slat": ("78948b", 113, 91),
    "steel": ("b4ada0", 96, 166),
    "dark": ("242626", 166, 0),
    "brass": ("d7a34d", 98, 161),
    "stripe": ("b04b32", 178, 0),
    "lamp": ("ffebc0", 87, 0),
    "brick": ("ad6852", 198, 0),
    "floor": ("93877a", 195, 0),
    "rolled": ("78948b", 113, 91),
    "panel": ("a65b32", 139, 0),
}


def atlas():
    rng = np.random.default_rng(397)
    y, x = (np.mgrid[:256, :256] - 7) / 242
    maps = [Image.new("RGB", (1024, 1024)) for _ in range(2)]
    for i, (key, (rgb, rough, metal)) in enumerate(FINISH.items()):
        grain = rng.normal(size=x.shape)
        streak = np.asarray(
            Image.fromarray(rng.normal(size=(5, 54)).astype("f")).resize((256, 256))
        )
        wear = grain * 2 + streak * 3
        if key in ("lime", "plinth", "concrete", "floor", "brick"):
            wear += grain * 8 - 23 * y**8 - 27 * np.maximum(streak, 0) * (1 - y) ** 4
        if key == "brick":
            course = (y * 14) % 1
            joint = (x * 2 + 0.5 * (np.floor(y * 14) % 2)) % 1
            wear += np.where((course < 0.063) | (joint < 0.029), 48, -14 * course)
        if key == "floor":
            wear -= np.exp(-(((abs(x - 0.5) - 0.255) / 0.05) ** 2)) * 32
        if key in ("oak", "cedar", "panel"):
            wear += 11 * np.sin(128 * x + 2 * streak) + streak * 7 - 42 * y**9
            if key == "panel":
                wear -= np.where((x * 9) % 1 < 0.066, 52, 0)
        if metal:
            wear += grain * 3 - 18 * y**7 + 10 * (1 - y) ** 8
        if key in ("slat", "rolled"):
            v = y if key == "slat" else (y * 24) % 1
            wear += 10 * np.sin(v * math.tau) - np.where(v > 0.9, 41, 0)
        color = np.array(list(bytes.fromhex(rgb))) + wear[:, :, None]
        if key in ("iron", "slat", "rolled", "steel"):
            rust = (grain * 0.33 + streak * 0.55 + 1.6 * y**12) > 2.1
            color[rust] = [114, 66, 42]
        mr = np.stack([x * 0, rough - 0.45 * wear, x * 0 + metal], axis=2)
        for img, data in zip(maps, (color, mr), strict=True):
            img.paste(
                Image.fromarray(data.clip(0, 255).astype("B")),
                (i % 4 * 256, i // 4 * 256),
            )
    refine(ROOT, "garages", Garage.rects, *maps)
    for img, name in zip(maps, ("paint", "surface"), strict=True):
        img.quantize(176, dither=Image.Dither.NONE).save(ROOT / f"{name}.png")


class Garage(Kit):
    normal_scale = 0.72
    output = ROOT
    rects: ClassVar = {
        k: (i % 4 * 256, i // 4 * 256, 256, 256) for i, k in enumerate(FINISH)
    }

    def face(self, key, points, u_span=(0, 1)):
        if key == "brick":
            width = math.dist(points[0], points[1])
            u_span = (0, min(1, width / 0.675))
        super().face(key, points, u_span)

    def __init__(self, style, lod):
        super().__init__()
        self.style = style
        self.near = lod == 0
        self.far = lod == 2
        self.deep = style in ("open", "gate")

    def occlusion(self, a):
        x, y, z = a[:, :3].T
        depth = np.interp(z, [-5.8, -3, -0.65, -0.48, 0], [0.27, 0.38, 0.6, 0.83, 1])
        # Darken only the reveals inside the bay, preserving the sunlit piers.
        corners = np.where((abs(x) > 1.2) & (z < -0.25), 0.78, 1)
        return (
            depth
            * corners
            * np.interp(y, [0, 0.32, 1.97, 2.3, 2.58, 3.6], [0.62, 1, 1, 0.69, 1, 0.95])
        )

    def surround(self):
        box = self.block
        trim = "brick" if self.style in ("wood", "gate") else "concrete"
        for a, b in ((-1.8, -1.35), (1.35, 1.8)):
            box("plinth", a, b, 0, 0.39, -0.65, 0)
            box(trim, a, b, 0.39, 2.58, -0.65, 0)
            if not self.far:
                box("concrete", a, b, 0.38, 0.416, 0, 0.026)
        box("lime", -1.8, 1.8, 2.58, 3.6, -0.65, 0)
        box("concrete", -1.35, 1.35, 2.30, 2.58, -0.65, 0)
        box("plinth", -1.8, 1.8, 2.535, 2.61, 0, 0.115)
        if not self.far:
            box("concrete", -1.8, 1.8, 2.61, 2.65, 0, 0.13)
            box("dark", -1.33, 1.33, 2.3, 2.33, 0, 0.027)
            # Recessed vent with angled metal blades.
            box("dark", -0.72, 0.72, 2.86, 3.28, 0, 0.012)
            for y in np.linspace(2.87, 3.22, 6):
                self.face(
                    "steel",
                    [
                        (-0.70, y, 0.056),
                        (0.70, y, 0.056),
                        (0.70, y + 0.058, 0.014),
                        (-0.70, y + 0.058, 0.014),
                    ],
                )
            for x in (-0.73, -0.015, 0.70):
                box("iron", x, x + 0.03, 2.84, 3.3, 0, 0.06)
        else:
            box("plinth", -0.72, 0.72, 2.86, 3.28, 0, 0.012, True)
        # Gate controls and the hood over the amber warning lens.
        box("iron", 1.455, 1.645, 1.06, 1.37, 0, 0.039)
        box("steel", 1.472, 1.628, 1.08, 1.35, 0.039, 0.044, True)
        box("dark", 1.499, 1.601, 1.238, 1.317, 0.044, 0.049, True)
        box("iron", 1.44, 1.66, 1.92, 2.15, 0, 0.07)
        box("brass", 1.46, 1.64, 1.95, 2.12, 0.07, 0.113, self.far)
        if self.near:
            for x in (1.507, 1.542, 1.577):
                for y in (1.11, 1.148, 1.186):
                    box("dark", x, x + 0.022, y, y + 0.023, 0.044, 0.05)
            box("steel", 1.425, 1.675, 2.15, 2.17, 0, 0.126)
        # The drain replaces a strip of concrete instead of sitting on the sidewalk.
        box("concrete", -1.35, 1.35, -0.035, 0, -0.16, 0)
        box("dark", -1.35, 1.35, -0.035, -0.005, -0.27, -0.16)
        box("floor", -1.35, 1.35, -0.035, 0, -0.65, -0.27)
        if self.near:
            for x in np.linspace(-1.33, 1.33, 45):
                self.face(
                    "steel",
                    [
                        (x - 0.014, 0, -0.16),
                        (x + 0.014, 0, -0.16),
                        (x + 0.014, 0, -0.27),
                        (x - 0.014, 0, -0.27),
                    ],
                )
        for x in (-1.35, 1.295):
            box("iron", x, x + 0.055, 0, 2.3, -0.58, -0.46)

    def interior(self):
        box = self.block
        box("floor", -1.35, 1.35, -0.035, 0, -5.8, -0.65)
        box("concrete", -1.40, 1.40, 2.50, 2.60, -5.8, -0.65)
        for y, h, key in (
            (0, 0.95, "plinth"),
            (0.95, 0.13, "stripe"),
            (1.08, 1.42, "lime"),
        ):
            box(key, -1.35, 1.35, y, y + h, -5.85, -5.8, True)
            for x in (-1.40, 1.35):
                box(key, x, x + 0.05, y, y + h, -5.85, -0.65)
        box("iron", 0.24, 1.14, 0, 2.08, -5.8, -5.76, self.far)
        box("slat", 0.3, 1.08, 0.045, 2.02, -5.76, -5.74, True)
        box("lamp", -0.69, 0.69, 2.43, 2.50, -3.5, -3.34)
        if not self.far:
            for z in (-1.6, -4.6):
                for x in (-1.35, 1.23):
                    box("concrete", x, x + 0.12, 0, 2.5, z - 0.24, z)
                    box("stripe", x, x + 0.12, 0.95, 1.08, z, z + 0.016, True)
            for x in (-0.85, 0.56):
                box("brass", x, x + 0.29, 0, 0.1, -5.32, -5.14)
            box("steel", 0.38, 0.53, 0.93, 0.97, -5.74, -5.67)

    def shutter(self):
        box = self.block
        if self.far:
            box("rolled", -1.31, 1.31, 0.055, 2.3, 0, -0.507, True)
        else:
            # Each slat has a folded lip and a recessed seam.
            for y in np.linspace(0.055, 2.3, 25)[:-1]:
                h = (2.3 - 0.055) / 24
                profile = [(y, -0.53), (y + 0.018, -0.495), (y + h, -0.53)]
                if self.near:
                    profile.insert(2, (y + 0.037, -0.495))
                for (a, z), (b, t) in itertools.pairwise(profile):
                    self.face(
                        "slat",
                        [(-1.31, a, z), (1.31, a, z), (1.31, b, t), (-1.31, b, t)],
                    )
        box("iron", -1.31, 1.31, 0, 0.06, -0.56, -0.45)
        if not self.far:
            for x in (-0.84, 0.60):
                box("dark", x, x + 0.24, 0.47, 0.54, -0.54, -0.481)
                box("steel", x, x + 0.24, 0.527, 0.551, -0.49, -0.436)

    def wood(self):
        box = self.block
        for a, b in ((-1.305, -0.006), (0.006, 1.305)):
            box(
                "cedar" if not self.far else "panel",
                a,
                b,
                0.0,
                2.3,
                -0.57,
                -0.51,
                self.far,
            )
            if not self.far:
                pitch = (b - a - 0.15) / 9
                for i in range(9):
                    x = a + 0.075 + pitch * i
                    box(
                        "oak" if i % 3 else "cedar",
                        x,
                        x + pitch - 0.005,
                        0.14,
                        2.2,
                        -0.51,
                        -0.485,
                        not self.near,
                    )
                for x in (a, b - 0.075):
                    box("cedar", x, x + 0.075, 0.03, 2.3, -0.51, -0.455)
            for y in (0.032, 1.01, 2.2):
                box("cedar", a, b, y, y + 0.10, -0.49, -0.443, self.far)
            for y in (0.24, 1.86):
                left, right = (a, a + 0.4) if a < 0 else (b - 0.4, b)
                box("iron", left, right, y, y + 0.056, -0.5, -0.436, self.far)
                if self.near:
                    for x in np.linspace(left + 0.048, right - 0.048, 3):
                        box(
                            "brass",
                            x - 0.009,
                            x + 0.009,
                            y + 0.019,
                            y + 0.037,
                            -0.436,
                            -0.426,
                        )
        box("dark", -0.012, 0.012, 0, 2.3, -0.59, -0.575, True)
        box("iron", 0.035, 0.125, 0.86, 1.21, -0.51, -0.42)
        box("brass", 0.074, 0.263, 1.035, 1.071, -0.42, -0.357)

    def gate(self):
        box = self.block
        for x in np.linspace(-1.27, 1.27, 23):
            box("iron", x - 0.013, x + 0.013, 0.10, 2.22, -0.536, -0.5, not self.near)
        for y in (0.05, 0.51, 1.72, 2.21):
            box("iron", -1.31, 1.31, y, y + 0.065, -0.55, -0.465, self.far)
        for x in (-1.31, -0.035, 1.24):
            box("iron", x, x + 0.07, 0.05, 2.275, -0.535, -0.459, self.far)
        if not self.far:
            # Two rows of curved ironwork inside the steel frame.
            for x in np.linspace(-1.155, 1.155, 11):
                for y in (0.31, 1.994):
                    for a, b in itertools.pairwise(
                        np.linspace(0, math.tau, 13 if self.near else 9)
                    ):

                        def point(angle, r, x=x, y=y):
                            return (
                                x + r * math.cos(angle),
                                y + r * math.sin(angle),
                                -0.457,
                            )

                        self.face(
                            "iron",
                            [
                                point(a, 0.115),
                                point(b, 0.115),
                                point(b, 0.1),
                                point(a, 0.1),
                            ],
                        )
        box("brass", 0.034, 0.106, 0.9, 1.17, -0.51, -0.43)

    def build(self):
        self.surround()
        if self.deep:
            self.interior()
            self.block("iron", -1.35, 1.35, 2.30, 2.50, -0.86, -0.65)
        if self.style != "open":
            getattr(self, self.style)()


def main():
    logging.basicConfig(level=logging.INFO)
    atlas()
    for style in STYLES:
        for lod in range(3):
            mesh = Garage(style, lod)
            mesh.build()
            mesh.save(f"{style}-{lod}")


if __name__ == "__main__":
    main()
