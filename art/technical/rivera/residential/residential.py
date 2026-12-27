"""Optional finishes for the four-storey walk-up and the stepped tower."""

import logging
from pathlib import Path

import numpy as np

from ..apartments.apartments import PROFILES, Building
from ..apartments.materials import add_normal, atlas
from ..brick.brick import BalconyDetails
from ..generate import Kit
from .materials import sample

ROOT = Path(__file__).resolve().parent
STYLES = ("plaster", "terrace")


class Residential(BalconyDetails, Building):
    rects = Building.rects.copy()
    for i, key in enumerate(("acacias", "brisas", "rust", "teal")):
        rects[key] = (512, i * 64, 256, 64)

    def face(self, key, points, u_span=(0, 1)):
        if key in ("acacias", "brisas", "rust", "teal"):
            Kit.face(self, key, points, u_span)
            return
        super().face(key, points, u_span)
        # Continuous weathering on the blind party walls of the smaller block.
        if (
            self.style == "plaster"
            and key == "cement"
            and abs(points[0][2] - points[1][2]) > 10
            and abs(self.parts[0][-1][3]) > 0.99
            and points[0][1] >= 3.4
        ):
            left, top, _, _ = self.rects[key]
            for i, (_, y, z) in enumerate(points, -4):
                u = (left + 7 - 242 * z / self.depth) / 1024
                v = (top + 7 + 242 * (12.16 - y) / 8.76) / 1024
                self.parts[0][i] = (*self.parts[0][i][:6], u, v)

    def ground(self):
        super().ground()
        tower = self.style == "terrace"
        box = self.block
        width, depth = (3.26, 1.44) if tower else (1.72, 0.85)
        box(
            "wood" if tower else "iron",
            -width,
            width,
            2.77,
            3.15,
            depth - 0.03,
            depth + 0.035,
        )
        self.panel(
            "brisas" if tower else "acacias", -1.1, 1.1, 2.78, 3.14, depth + 0.04
        )
        if self.lod == 2:
            return
        box("stone", -width, width, 3.15, 3.19, depth - 0.13, depth + 0.06)
        box("stone", -1.39, 1.39, 0.055, 0.075, -1.02, 0.18)
        if not tower:
            box("wood", -1.66, 1.66, 2.78, 2.85, -1.04, 0.82)
        for sign in (-1, 1):
            x = sign * (1.83 if tower else 1.54)
            z = 0.31 if tower else 0.04
            if tower:
                for dx in (-0.15, -0.05, 0.05, 0.15):
                    box(
                        "wood", x + dx - 0.041, x + dx + 0.041, 0.24, 2.81, z, z + 0.045
                    )
            else:
                box("tile", x - 0.143, x + 0.143, 0.035, 2.78, z, z + 0.01)
                box("stone", x - 0.15, x + 0.15, 0, 0.32, z - 0.07, z + 0.035)
            if not self.lod:
                box("iron", x - 0.084, x + 0.084, 1.52, 2.15, z + 0.01, z + 0.095)
                box("white", x - 0.052, x + 0.052, 1.59, 2.08, z + 0.095, z + 0.134)
                box("iron", x - 0.09, x + 0.09, 2.08, 2.15, z + 0.015, z + 0.15)
        if not self.lod:
            for y in (0.19, 2.29, 2.68):
                box("iron", -1.04, 1.04, y, y + 0.039, -1.04, -0.963)
            if tower:
                for x in (-2.68, 0, 2.68):
                    box("white", x - 0.17, x + 0.17, 2.786, 2.81, 0.6, 0.78)
                for x in (-0.998, 0, 0.998):
                    box("iron", x - 0.034, x + 0.034, 0.08, 2.72, -1.04, -0.956)

    def balcony(self, l, r, y):
        super().balcony(l, r, y)
        tower = self.style == "terrace"
        if self.lod == 2 or (tower and r - l < 4):
            return
        floor = round((y - 3.4) / 2.92)
        self.block("stone", l, r, y - 0.074, y - 0.015, 1.23, 1.25)
        if tower:
            # Stay inside one bay to clear the vertical privacy fins.
            if (floor, l < 0) in (
                (0, True),
                (1, False),
                (3, True),
                (5, False),
                (6, True),
                (8, False),
            ):
                a = l + 0.23 if l < 0 else r - 3.04
                self.awning(a, a + 2.81, y, 1.18 if floor % 2 == 0 else 0.84, "teal")
            if not self.lod and (floor, l < 0) in (
                (0, False),
                (1, True),
                (3, False),
                (5, True),
            ):
                self.planter(r - 0.95 if l < 0 else l + 0.97, y + 1.03, "stone")
        else:
            if floor == 0:
                self.awning(l + 0.14, r - 0.14, y, 1.15, "rust")
            if not self.lod:
                self.planter(l + 0.89 if floor % 2 else r - 0.83, y + 1.002, "wood")
                self.block("iron", l, r, y + 0.74, y + 0.775, 1.125, 1.19)

    def occlusion(self, a):
        base = super().occlusion(a)
        x, y, z = a[:, :3].T
        base *= np.where(
            (y > 3.4) & (z > 0), 0.94 + 0.06 * np.cos(x * 2.3 + y * 0.63), 1
        )
        return base


def generate(output=ROOT):
    atlas(output, Building.rects, sample)
    for style in STYLES:
        for lod in range(3):
            model = Residential(style, lod, *PROFILES[style])
            model.output = output
            model.save(f"{style}-{lod}")
            add_normal(output / f"{style}-{lod}.glb")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    generate()
