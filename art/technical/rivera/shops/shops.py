"""Four optional high-detail shop fronts, +Z towards the pavement."""

import logging
import math
from pathlib import Path
from typing import ClassVar

import numpy as np

from ..grocer.grocer import DetailedBay
from .materials import RECTS, SIGNS, atlas

ROOT = Path(__file__).resolve().parent
POSTS = {
    "pharmacy": (0.10, 1.87),
    "bakery": (-0.97, 1.94),
    "cafe": (-1.03, 1.29),
    "fashion": (0.29, 1.72),
}


class Shop(DetailedBay):
    rects: ClassVar = RECTS

    def __init__(self, shop, lod):
        self.shop = shop
        self.window_posts = POSTS[shop]
        self.row = 0
        self.fabric = False
        super().__init__(shop, lod)

    def occlusion(self, a):
        ao = super().occlusion(a)
        # A strip over the worktop, strongest at menu height.
        if self.shop in ("cafe", "pharmacy"):
            y, z = a[:, 1], a[:, 2]
            ao += 0.34 * np.exp(-((y - 1.86) ** 2 * 2.8 + (z + 3.12) ** 2 * 2.1))
        return np.minimum(1, ao)

    def canopy(self, shop):
        self.fabric = True
        super().canopy(shop)
        self.fabric = False

    def face(self, key, points, u_span=(0, 1)):
        if self.fabric and key == "wine":
            key = "awning"
        super().face(key, points, u_span)

    def box(self, key, x, y, z, w, h, d):
        if key == "dark" and w > 3 and y < 0.4:
            key = "plinth"
        if key == "oak" and h > 0.78 and z < -1:
            key = "panel"
        super().box(key, x, y, z, w, h, d)

    def card(self, key, x, b, z, w, h):
        if key == "care":
            if self.row % 3 == 1:
                key = "care_alt"
            self.row += 1
        super().card(key, x, b, z, w, h)

    def front(self, shop):
        super().front(shop)
        self.card("hours", -1.8, 1.055, -0.607, 0.362, 0.194)
        self.box("iron", -1.87, 0.158, -0.546, 1.046, 0.134, 0.033)
        if self.lod < 2:
            for i in range(5):
                self.box("iron", -1.87, 0.053, -0.12 - i * 0.066, 0.96, 0.006, 0.022)
            for x in (-2.58, 2.58):
                self.box("iron", x, 1.48, 0.024, 0.024, 2.56, 0.044)
                for y in (0.47, 1.65, 2.59):
                    self.box("steel", x, y, 0.047, 0.052, 0.034, 0.025)
        if shop in ("bakery", "cafe") and not self.lod:
            for x in (-1.82, 0, 1.82):
                self.beam("iron", (x, 3.48, 0), (x, 3.48, 0.33), 0.024)
                self.vessel(
                    "iron", [(0.108, 3.375), (0.033, 3.48)], (x, 0, 0.33), sides=8
                )
                self.vessel(
                    "light", [(0.067, 3.36), (0.079, 3.376)], (x, 0, 0.33), sides=8
                )

    def display(self, shop):
        getattr(self, "show_" + shop)()

    def pharmacy(self):
        for x, rows in ((-1.57, 5), (0, 4), (1.57, 6)):
            self.shelves(x, -3.07, 1.5, "care", rows)
        self.counter(1.38, -1.68, 1.68)
        self.shelves(-0.45, -1.38, 1.31, "care", 4)
        self.card("cosmetic", 0, 1.77, -3.27, 1.01, 0.48)
        if self.lod < 2:
            for x in (-1.57, 0, 1.57):
                self.box("white", x, 2.74, -2.65, 1.08, 0.04, 0.17)
                self.box("light", x, 2.708, -2.65, 1.03, 0.026, 0.143)

    def show_pharmacy(self):
        self.box("steel", -0.41, 2.628, -0.49, 0.02, 0.264, 0.02)
        for w, h in ((0.714, 0.232), (0.232, 0.714)):
            self.box("jade", -0.41, 2.15, -0.49, w, h, 0.09)
            self.card("white", -0.41, 2.15 - 0.407 * h, -0.439, 0.81 * w, 0.814 * h)
        for i, (label, accent) in enumerate(
            (("soap", "blue"), ("cosmetic", "jade"), ("sun", "loaf"))
        ):
            x = 0.43 + i * 0.535
            y = 0.915 + 0.243 * i
            self.box("mint", x, (y + 0.49) / 2, -0.681, 0.501, y - 0.49, 0.495)
            self.box("white", x, y, -0.681, 0.518, 0.031, 0.506)
            self.card(label, x, y - 0.275, -0.427, 0.422, 0.224)
            for j in (-1, 0, 1):
                a = x + j * 0.145
                h = 0.212 + 0.09 * (j == 0) + 0.034 * i
                if not self.lod and j != 1:
                    self.vessel(
                        "white",
                        [(0.053, 0), (0.056, h - 0.044), (0.031, h)],
                        (a, y + 0.016, -0.608),
                        sides=10,
                    )
                    self.vessel(
                        accent,
                        [(0.033, h), (0.033, h + 0.045)],
                        (a, y + 0.016, -0.608),
                        sides=8,
                    )
                    self.vessel(
                        accent,
                        [(0.057, 0.048), (0.057, 0.114)],
                        (a, y + 0.016, -0.608),
                        sides=10,
                    )
                else:
                    self.box("white", a, y + 0.016 + h / 2, -0.62, 0.119, h, 0.12)
                    self.card(label, a, y + 0.095, -0.558, 0.113, 0.068)
        self.card("sun", 2.124, 1.83, -0.166, 0.439, 0.25)

    def show_bakery(self):
        self.box("panel", 0.62, 0.625, -0.665, 3.37, 0.27, 0.57)
        self.card("daily", 0.58, 0.545, -0.374, 0.805, 0.172)
        self.card("wheat", 0.53, 1.90, -0.685, 2.42, 0.45)
        for x in (-0.52, 1.58):
            self.box("iron", x, 2.552, -0.693, 0.01, 0.41, 0.014)
        for x, label, y in ((-0.22, "loaves", 0.84), (1.42, "rolls", 0.78)):
            self.box("oak", x, (y + 0.76) / 2, -0.691, 1.535, y - 0.76, 0.51)
            self.box("honey", x, y + 0.026, -0.691, 1.54, 0.052, 0.532)
            self.card(label, x, y - 0.068, -0.324, 0.334, 0.164)
            self.box("steel", x, y - 0.005, -0.379, 0.031, 0.029, 0.109)
            if x < 0:
                self.bread(x, -0.691, y + 0.052)
            elif self.lod == 2:
                self.box("straw", x, y + 0.124, -0.69, 1.39, 0.144, 0.384)
            else:
                for row in range(2):
                    for i in range(6):
                        cx = x + (i - 2.5) * 0.236
                        z = -0.57 - row * 0.221
                        self.vessel(
                            "loaf" if i % 2 else "straw",
                            [
                                (0.078, 0.052),
                                (0.109, 0.10),
                                (0.077, 0.174),
                                (0.035, 0.191),
                            ],
                            (cx, y, z),
                            sides=8 if not self.lod else 6,
                        )
                        if not self.lod:
                            self.beam(
                                "white",
                                (cx - 0.05, y + 0.18, z - 0.023),
                                (cx + 0.05, y + 0.18, z + 0.023),
                                0.013,
                            )

    def cafe(self):
        super().cafe()
        self.box("iron", 0.53, 2.252, -3.16, 2.64, 0.076, 0.29)
        self.box("light", 0.53, 2.21, -3.07, 2.53, 0.016, 0.085)
        if self.lod < 2:
            for x in (-0.786, 1.846):
                self.box("oak", x, 1.876, -3.23, 0.071, 0.674, 0.115)
            self.box("oak", 0.53, 1.541, -3.23, 2.70, 0.055, 0.115)

    def show_cafe(self):
        self.box("oak", 0.64, 0.846, -0.536, 3.44, 0.068, 0.49)
        for x in (-0.98, 2.26):
            self.box("iron", x, 0.65, -0.51, 0.046, 0.32, 0.043)
        self.box("gold", 0.64, 0.841, -0.287, 3.43, 0.025, 0.014)
        for x in (-0.63, 0.14, 0.86):
            self.vessel("white", [(0.116, 0.88), (0.123, 0.899)], (x, 0, -0.49))
            self.vessel("white", [(0.048, 0.899), (0.075, 1.016)], (x, 0, -0.49))
            self.vessel("dark", [(0.066, 1.016), (0.065, 1.019)], (x, 0, -0.49))
            if not self.lod:
                for i in range(6):

                    def handle(j, x=x):
                        t = math.pi * j / 6
                        return (
                            x + 0.059 + 0.052 * math.sin(t),
                            0.963 + 0.031 * math.cos(t),
                            -0.49,
                        )

                    self.beam("white", handle(i), handle(i + 1), 0.014)
        if self.lod < 2:
            # Alfajores on a low counter stand, with a thin filling between biscuits.
            self.vessel(
                "gold",
                [(0.10, 0.88), (0.10, 0.898), (0.025, 0.91), (0.025, 1.038)],
                (0.513, 0, -0.516),
                sides=8,
            )
            self.vessel(
                "white", [(0.167, 1.038), (0.18, 1.061)], (0.513, 0, -0.516), sides=10
            )
            for x, z in ((0.447, -0.458), (0.583, -0.458), (0.512, -0.575)):
                for k, y, h in (
                    ("straw", 1.061, 0.026),
                    ("oak", 1.087, 0.015),
                    ("straw", 1.102, 0.026),
                ):
                    self.vessel(k, [(0.058, y), (0.058, y + h)], (x, 0, z), sides=8)
        self.box("dark", 1.816, 1.162, -0.486, 0.778, 0.564, 0.044)
        self.card("brunch", 1.816, 0.923, -0.46, 0.709, 0.456)
        self.box("oak", 1.816, 0.91, -0.493, 0.838, 0.06, 0.23)
        for i in range(3):
            x = -0.926 + i * 0.176
            self.box("coffee", x, 1.241, -2.511, 0.157, 0.35, 0.132)
        if self.lod < 2:
            for x in (-0.79, 1.01):
                self.box("steel", x, 1.034, -0.676, 0.13, 0.308, 0.10)
                for i in range(4):
                    self.box("linen", x, 1.168 + i * 0.015, -0.676, 0.142, 0.01, 0.103)

    def garment(self, x, z, base, key, skirt=False):
        fabric = {"blue": "denim", "wine": "wool", "linen": "pleat"}.get(key, key)
        super().garment(x, z, base, fabric, skirt)
        if self.lod < 2:
            for sign in (-1, 1):
                self.beam(
                    "linen",
                    (x + sign * 0.09, base + 0.763, z + 0.073),
                    (x + sign * 0.027, base + 0.681, z + 0.127),
                    0.046,
                    0.014,
                )
            self.box("gold", x, base + 0.389, z + 0.096, 0.084, 0.042, 0.015)
            if not self.lod:
                self.card("collection", x + 0.142, base + 0.45, z + 0.131, 0.08, 0.057)

    def show_fashion(self):
        super().display("fashion")
        self.card("offer", 2.055, 1.628, -0.165, 0.548, 0.34)
        self.card("collection", -0.18, 0.515, -0.343, 0.571, 0.168)
        self.box("panel", 0.609, 0.545, -0.597, 0.53, 0.11, 0.412)
        for i, key in enumerate(("denim", "pleat", "wool", "denim")):
            self.box(
                key, 0.61, 0.637 + i * 0.074, -0.597, 0.443 - 0.009 * i, 0.074, 0.34
            )
        if not self.lod:
            for x in (-0.2, 1.30):
                self.vessel(
                    "gold",
                    [(0.086, 0), (0.104, 0.022), (0.086, 0.053)],
                    (x, 1.748 if x < 0 else 1.928, -0.63),
                    sides=10,
                )


def generate(output=ROOT):
    output.mkdir(exist_ok=True, parents=True)
    atlas(output)
    for shop in SIGNS:
        for lod in range(3):
            model = Shop(shop, lod)
            model.output = output
            model.save(f"{shop}-{lod}")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    generate()
