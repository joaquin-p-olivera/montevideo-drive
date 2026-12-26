"""A detailed alternative to the F0-99 market, with the same envelope and doorway."""

import logging
from typing import ClassVar

import numpy as np

from ..displays.displays import Bay
from .materials import RECTS, ROOT, atlas


class DetailedBay(Bay):
    normal_scale = 0.62
    pull_finish = "light"

    def occlusion(self, a):
        x, y, z = a[:, :3].T
        if self.right:
            x = -x
        # Independent of camera and sun. Shade reveals, contact zones and deep shelves.
        depth = np.clip(-z / 3.38, 0, 1)
        ao = (0.91 - 0.76 * np.sqrt(depth)) * (0.55 + 0.45 * np.clip(y * 2.7, 0, 1))
        ao *= 0.55 + 0.45 * np.clip(a[:, 4] + a[:, 5], 0, 1)
        ao *= 1 - 0.28 * np.exp(-np.abs(y - 2.76) * 6)
        for cx in (-1.85, -0.34, 1.56):
            ao += 0.38 * np.exp(
                -((x - cx) ** 2 + 0.68 * (y - 1.68) ** 2 + 0.54 * (z + 1.13) ** 2) * 2.0
            )
        # Local pools under shelf lights and warmth at the window.
        ao += 0.36 * np.exp(-((y - 0.99) ** 2 * 10 + (z + 0.56) ** 2 * 12))
        ao += 0.19 * np.exp(-((y - 1.45) ** 2 + (z + 2.98) ** 2 * 7))
        return np.clip(ao, 0.045, 1)


class Grocer(DetailedBay):
    rects: ClassVar = RECTS
    window_posts = (-0.048, 0.974)

    def __init__(self, lod):
        self.shelf_row = 0
        self.fabric = False
        super().__init__("market", lod)

    def canopy(self, shop):
        self.fabric = True
        super().canopy(shop)
        self.fabric = False

    def face(self, key, points, u_span=(0, 1)):
        if key == "jade" and self.fabric:
            key = "awning"
        super().face(key, points, u_span)

    def box(self, key, x, y, z, w, h, d):
        if key == "dark" and w > 3 and y < 0.4:
            key = "plinth"
        if key == "jade" and h > 0.78 and z < -1:
            key = "panel"
        super().box(key, x, y, z, w, h, d)

    def card(self, key, x, b, z, w, h):
        if key == "groceries":
            key = (
                "groceries",
                "tea",
                "pasta",
                "tea",
                "groceries",
                "pasta",
                "groceries",
            )[self.shelf_row % 7]
            self.shelf_row += 1
        if key in ("open", "cold"):
            h *= 1.14
        super().card(key, x, b, z, w, h)

    def market(self):
        for x, rows in ((-1.53, 4), (0.03, 6), (1.59, 5)):
            self.shelves(x, -3.07, 1.5, "groceries", rows)
        self.fridge(1.87, -1.86)
        self.counter(-0.44, -1.64, 1.34)
        self.shelves(0.81, -1.59, 0.82, "groceries", 3)
        self.card("coffee", -1.53, 1.78, -3.24, 1.24, 0.52)
        if self.lod < 2:
            for x in (-1.53, 0.03, 1.59):
                self.box("light", x, 2.45, -2.95, 1.11, 0.041, 0.12)
                for s in (-1, 1):
                    self.box("iron", x + s * 0.43, 2.61, -2.95, 0.012, 0.32, 0.012)
            for i in range(4):
                self.box("bag", 0.52 + 0.19 * i, 1.47, -1.53, 0.161, 0.32, 0.20)

    def crate(self, x, top, key, tag, index):
        z = -0.678
        self.box("oak", x, (top + 0.49) / 2, z, 0.89, top - 0.49, 0.52)
        self.box("dark", x, top - 0.014, z, 0.91, 0.03, 0.54)
        for side in (-1, 1):
            self.box("oak", x + side * 0.44, top - 0.082, z, 0.048, 0.34, 0.55)
        for dy in (-0.18, -0.045, 0.047):
            self.box("honey", x, top + dy, -0.396, 0.932, 0.075, 0.044)
        if self.lod == 2:
            self.box(key, x, top + 0.10, z, 0.84, 0.17, 0.48)
        else:
            rng = np.random.default_rng(260 + index)
            for row in range(3 if self.lod == 0 else 2):
                if row:
                    self.box(
                        "oak",
                        x,
                        top + row * 0.017,
                        -0.507 - row * 0.158,
                        0.838,
                        row * 0.034,
                        0.158,
                    )
                for col in range(5):
                    cx = x + (col - 2) * 0.158 + rng.uniform(-0.012, 0.012)
                    cz = -0.507 - row * 0.158
                    cy = top + row * 0.034
                    r = rng.uniform(0.070, 0.081)
                    self.vessel(
                        key,
                        [
                            (r * 0.55, 0),
                            (r, 0.073),
                            (r * 0.77, 0.126),
                            (r * 0.27, 0.146),
                        ]
                        if not self.lod
                        else [(r, 0), (r, 0.113), (r * 0.33, 0.15)],
                        (cx, cy, cz),
                        sides=8 if not self.lod else 6,
                    )
                    if not self.lod and (row + col) % 3 == 0:
                        self.beam(
                            "leaf",
                            (cx, cy + 0.14, cz),
                            (cx + 0.032, cy + 0.175, cz),
                            0.012,
                        )
        if not self.lod:
            for side in (-1, 1):
                for dy in (-0.18, -0.045, 0.047):
                    self.card(
                        "iron", x + side * 0.418, top + dy - 0.008, -0.372, 0.016, 0.016
                    )
        self.card(tag, x + 0.04, top - 0.165, -0.358, 0.274, 0.196)

    def display(self, shop):
        # Leave a clear sightline to the register. The tall fixture occupies one side only.
        self.crate(-0.56, 0.78, "red", "tomato", 0)
        self.crate(0.46, 0.69, "gold", "orange", 1)
        self.crate(1.47, 0.94, "leaf", "apple", 2)
        self.box("panel", 1.73, 1.455, -0.89, 0.956, 0.57, 0.18)
        self.card("board", 1.73, 1.212, -0.795, 0.90, 0.486)
        for x in (1.39, 1.83):
            self.box("oak", x, 1.063, -0.90, 0.038, 0.225, 0.044)
        self.card("mate", 1.76, 1.802, -0.166, 0.86, 0.446)
        # A narrow paper schedule, placed away from the pull and the open sign.
        self.card("hours", -1.79, 1.033, -0.606, 0.281, 0.228)
        self.box("iron", -1.87, 0.182, -0.551, 1.029, 0.121, 0.021)
        if self.lod < 2:
            for x in (-2.58, 2.58):
                self.box("iron", x, 1.49, 0.025, 0.028, 2.56, 0.05)
                for y in (0.51, 1.82, 2.55):
                    self.box("steel", x, y, 0.057, 0.052, 0.033, 0.023)
            for i in range(5):
                self.box("iron", -1.87, 0.053, -0.12 - i * 0.066, 0.96, 0.006, 0.022)
            for x in (-1.12, 2.37):
                self.box("dark", x, 1.53, -0.054, 0.043, 2.02, 0.05)
        if self.lod == 0:
            for x in (-1.91, -0.66, 0.66, 1.91):
                self.beam("iron", (x, 3.48, 0), (x, 3.48, 0.32), 0.022)
                self.vessel(
                    "iron", [(0.115, 3.39), (0.042, 3.47)], (x, 0, 0.32), sides=8
                )
                self.vessel(
                    "light", [(0.084, 3.38), (0.084, 3.391)], (x, 0, 0.32), sides=8
                )


def generate(output=ROOT):
    output.mkdir(exist_ok=True, parents=True)
    atlas(output)
    for lod in range(3):
        model = Grocer(lod)
        model.output = output
        model.save(f"market-{lod}")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    generate()
