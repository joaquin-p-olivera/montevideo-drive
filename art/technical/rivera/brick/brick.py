"""A single residential material study on the existing eight-storey shell."""

import logging
from pathlib import Path

import numpy as np

from ..apartments.apartments import PROFILES, Building
from ..apartments.materials import add_normal, atlas
from ..generate import Kit
from .materials import sample

ROOT = Path(__file__).resolve().parent


class BalconyDetails:
    def awning(self, l, r, y, z, fabric="screen"):
        high = y + 2.62
        low = high - 0.58 * z
        top = [(l, low, z), (r, low, z), (r, high, 0.2), (l, high, 0.2)]
        self.face(fabric, top)
        self.face(fabric, top[::-1])
        self.panel(fabric, l, r, low - 0.16, low, z)
        if not self.lod:
            self.block("iron", l, r, low - 0.026, low, z - 0.029, z + 0.008)
            for x in (l, r):
                self.beam("iron", (x, y + 1.47, 0.18), (x, low, z), 0.021)

    def planter(self, x, y, rim="brick"):
        for u in (x - 0.31, x + 0.31):
            self.block("iron", u - 0.023, u + 0.023, y - 0.035, y, 0.85, 1.16)
        self.block("wood", x - 0.46, x + 0.46, y, y + 0.2, 0.86, 1.115)
        self.block(rim, x - 0.49, x + 0.49, y + 0.16, y + 0.22, 0.84, 1.123)
        rng = np.random.default_rng(round(y * 100))
        for _ in range(38):
            u = x + rng.uniform(-0.43, 0.43)
            v = y + 0.22
            dx = rng.uniform(-0.16, 0.16)
            h = rng.uniform(0.08, 0.43)
            z = rng.uniform(0.86, 1.19)
            leaf = [
                (u - 0.034, v, 1),
                (u + 0.034, v, 1),
                (u + dx + 0.014, v + h, z),
                (u + dx - 0.014, v + h, z),
            ]
            self.face("tile", leaf)
            self.face("tile", leaf[::-1])


class Residence(BalconyDetails, Building):
    def face(self, key, points, u_span=(0, 1)):
        if key == "lime":
            Kit.face(self, key, points, u_span)
        else:
            super().face(key, points, u_span)

        # Map the whole party wall continuously instead of restarting rain
        # deposits on every floor. Keep the same scale on both sides.
        if (
            key == "cement"
            and abs(self.parts[0][-1][3]) > 0.99
            and abs(points[0][2] - points[1][2]) > 10
            and points[0][1] >= 3.4
        ):
            left, top, _, _ = self.rects[key]
            for i, (_, y, z) in enumerate(points, -4):
                u = (left + 7 - 242 * z / self.depth) / 1024
                v = (top + 7 + 242 * (23.84 - y) / 20.44) / 1024
                self.parts[0][i] = (*self.parts[0][i][:6], u, v)

    def ground(self):
        super().ground()
        box = self.block
        # Stepped canopy with a recessed wood soffit and a painted fascia.
        box("wood", -1.66, 1.66, 2.785, 2.85, -1.04, 0.79)
        box("iron", -1.73, 1.73, 2.76, 3.11, 0.8, 0.89)
        self.panel("lime", -0.91, 0.91, 2.765, 3.105, 0.895)
        if self.lod == 2:
            return
        box("cement", -1.74, 1.74, 3.11, 3.15, 0.77, 0.91)
        box("stone", -1.4, 1.4, 0.055, 0.078, -0.82, 0.12)
        for s in (-1, 1):
            l, r = sorted((s * 1.68, s * (self.half - 0.28)))
            box("iron", l, r, 2.648, 2.724, -0.23, 0.03)
            x = s * 1.54
            box("stone", x - 0.15, x + 0.15, 0, 0.32, -1.04, 0.062)
            if not self.lod:
                box("iron", x - 0.09, x + 0.09, 1.68, 2.14, 0.04, 0.115)
                box("white", x - 0.061, x + 0.061, 1.74, 2.08, 0.115, 0.16)
                box("iron", x - 0.103, x + 0.103, 2.08, 2.14, 0.04, 0.17)
        if not self.lod:
            for y in (0.16, 2.24, 2.69):
                box("iron", -1.04, 1.04, y, y + 0.046, -1.04, -0.962)
            for x in (1.73, 3.23, 4.72):
                box("iron", x - 0.035, x + 0.035, 0.02, 2.65, -0.23, -0.15)

    def balcony(self, l, r, y):
        super().balcony(l, r, y)
        if self.lod == 2:
            return
        floor = round((y - 3.4) / 2.92)
        left = l < 0
        self.block("stone", l, r, y - 0.04, y + 0.014, 1.213, 1.25)
        if (floor, left) in ((0, True), (2, False), (3, True), (5, False)):
            self.awning(l + 0.13, r - 0.13, y, 1.18 if floor in (0, 5) else 0.72)
        if not self.lod and (floor, left) in (
            (0, False),
            (1, True),
            (3, False),
            (4, True),
        ):
            self.planter(l + 0.82 if left else r - 0.92, y + 0.76)

    def occlusion(self, a):
        base = super().occlusion(a)
        x, y, z = a[:, :3].T
        # Water darkens the slab joints and the bottom of projecting piers.
        phase = np.mod(y - 3.4, 2.92)
        base *= np.where((z > 1.1) & (phase < 0.06), 0.66, 1)
        base *= np.where(
            (z > 0) & (y > 3.4), 0.92 + 0.08 * np.cos(x * 3.2 + y * 0.87), 1
        )
        return base


def generate(output=ROOT):
    atlas(output, Building.rects, sample)
    for lod in range(3):
        building = Residence("brick", lod, *PROFILES["brick"])
        building.output = output
        building.save(f"brick-{lod}")
        add_normal(output / f"brick-{lod}.glb")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    generate()
