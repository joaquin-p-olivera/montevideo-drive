"""Street-level residential portals for the Rivera modular kit."""

import logging
import math
from pathlib import Path
from typing import ClassVar

import numpy as np
from PIL import Image

from art.technical.rivera.finishes.relief import refine
from art.technical.rivera.generate import Kit

ROOT = Path(__file__).resolve().parent
# Albedo, roughness and metalness in atlas order.
FINISH = {
    "lime": ("dbcba9", 198, 0),
    "stone": ("ac9986", 174, 0),
    "tile": ("437570", 104, 0),
    "floor": ("c4b098", 147, 0),
    "bronze": ("b88949", 99, 165),
    "ink": ("233233", 125, 99),
    "wood": ("89472a", 128, 0),
    "glass": ("80b7c0", 50, 0),
    "letter": ("ede2ce", 172, 0),
    "slot": ("191a1d", 185, 0),
    "lobby": ("4d4440", 202, 0),
    "lamp": ("ffe09c", 90, 0),
    "clay": ("904f39", 169, 0),
    "slate": ("595c59", 161, 0),
    "oak": ("b06e40", 139, 0),
    "silver": ("cecec2", 94, 153),
}
STYLES = ("bronze", "grille", "timber")


def atlas():
    rng = np.random.default_rng(389)
    y, x = np.mgrid[:256, :256] / 255
    maps = [Image.new("RGB", (1024, 1024)) for _ in range(2)]
    for i, (key, (rgb, rough, metal)) in enumerate(FINISH.items()):
        grain = rng.normal(size=x.shape)
        streak = np.asarray(
            Image.fromarray(rng.normal(size=(6, 50)).astype("f")).resize((256, 256))
        )
        wear = grain * 2 + streak * 2
        if key in ("wood", "oak"):
            wear += 11 * np.sin(x * 133 + streak * 1.8) + streak * 7
        if key in ("stone", "floor", "slate"):
            wear += (
                grain * 10
                + np.where(grain > 1.55, 52, 0)
                - np.where(grain < -1.32, 45, 0)
            )
        if key in ("lime", "stone", "tile", "clay", "slate"):
            wear += grain * 5 - 28 * y**9 - 17 * np.maximum(streak, 0) * (1 - y) ** 3
        if key in ("tile", "clay"):
            wear -= np.where(((x * 2) % 1 < 0.035) | ((y * 8) % 1 < 0.038), 34, 0)
            wear += np.sin(y * 8 * math.tau) * 7
        if key == "glass":
            wear = 45 - 85 * y + streak * 2
        if metal:
            wear += grain * 3 - 21 * y**9 + 15 * (1 - y) ** 14
        color = np.array(list(bytes.fromhex(rgb))) + wear[:, :, None]
        mr = np.stack([0 * x, rough - 0.52 * wear, metal + 0 * y], axis=2)
        for img, data in zip(maps, (color, mr), strict=True):
            img.paste(
                Image.fromarray(data.clip(0, 255).astype("B")),
                (i % 4 * 256, i // 4 * 256),
            )
    refine(ROOT, "entrances", Portal.rects, *maps)
    for img, name in zip(maps, ("paint", "surface"), strict=True):
        img.quantize(192, dither=Image.Dither.NONE).save(ROOT / f"{name}.png")


class Portal(Kit):
    normal_scale = 0.72
    output = ROOT
    rects: ClassVar = {
        k: (i % 4 * 256, i // 4 * 256, 256, 256) for i, k in enumerate(FINISH)
    }

    def __init__(self, style, lod):
        super().__init__()
        self.near = lod == 0
        self.far = lod == 2
        self.style = style
        self.base = {"bronze": 0, "grille": 0.3, "timber": 0.15}[style]
        self.frame = {"bronze": "bronze", "grille": "ink", "timber": "wood"}[style]

    def occlusion(self, a):
        x, y, z = a[:, :3].T
        reveal = np.interp(z, [-1.6, -0.85, -0.12, 0.03], [0.46, 0.76, 0.94, 1])
        edges = np.interp(
            y, [0, 0.3, 2.35, 2.94, 3.15, 3.6], [0.59, 1, 1, 0.69, 1, 0.94]
        )
        return reveal * edges * np.where((abs(x) > 0.66) & (z < -0.2), 0.82, 1)

    def surround(self):
        box = self.block
        trim = {"bronze": "stone", "grille": "tile", "timber": "clay"}[self.style]
        for left, right in [(-1.2, -0.76), (0.76, 1.2)]:
            box("slate", left, right, 0, 0.42, -1.6, 0)
            box(trim, left, right, 0.42, 2.94, -1.6, 0)
            if not self.far:
                box("stone", left, right, 0.4, 0.44, -0.04, 0.024)
                for x in (left + 0.028, right - 0.042):
                    box("lime", x, x + 0.014, 0.44, 2.94, 0, 0.012)
        box("lime", -1.2, 1.2, 2.94, 3.6, -1.6, 0)
        box("stone", -1.2, 1.2, 2.94, 3.02, 0, 0.088)
        box(self.frame, -0.78, 0.78, 2.90, 2.94, -0.86, 0.045)
        for x in (-0.76, 0.712):
            box(self.frame, x, x + 0.048, self.base, 2.9, -0.85, -0.79, self.far)
        if not self.far:
            box("lamp", -0.23, 0.23, 2.87, 2.9, -0.62, -0.35)
            box("slate", -1.2, 1.2, 3.49, 3.52, 0, 0.02)
            # Shallow flutes above the opening, aligned with the transom.
            for x in (-0.48, -0.24, 0, 0.24, 0.48):
                box(trim, x - 0.068, x + 0.068, 3.13, 3.37, 0, 0.025, not self.near)
                box(
                    self.frame,
                    x - 0.012,
                    x + 0.012,
                    3.16,
                    3.34,
                    0.025,
                    0.033,
                    not self.near,
                )
        # Keep all treads behind the facade plane.
        steps = round(self.base / 0.15)
        for j in range(steps):
            z = -0.315 * j
            box(
                "stone",
                -0.76,
                0.76,
                0,
                0.15 * (j + 1),
                z - 0.315,
                z if self.far else z - 0.004,
            )
            if not self.far:
                box(
                    "slate",
                    -0.76,
                    0.76,
                    0.15 * (j + 1) - 0.028,
                    0.15 * (j + 1) + 0.002,
                    z - 0.04,
                    z,
                )
        box(
            "floor",
            -0.76,
            0.76,
            self.base - 0.025 if steps else 0,
            self.base + 0.012,
            -1.6,
            -0.315 * steps,
        )
        if not self.far:
            box(
                "slate",
                -0.5,
                0.5,
                self.base + 0.012,
                self.base + 0.019,
                -0.74,
                -0.32 if steps < 2 else -0.64,
            )
        box("lobby", -0.76, 0.76, 0, 2.94, -1.64, -1.6)
        box("wood", -0.38, 0.38, self.base, 2.14, -1.6, -1.55, self.far)
        box("lamp", -0.27, 0.27, 2.35, 2.43, -1.6, -1.54, True)
        if not self.far:
            for x in (-0.61, 0.48):
                box("stone", x, x + 0.13, self.base, 2.67, -1.6, -1.54)

    def intercom(self):
        box = self.block

        box("ink", -1.095, -0.87, 1.04, 1.58, -0.52, 0.022)
        box("silver", -1.076, -0.889, 1.06, 1.56, 0.022, 0.031, True)
        box("slot", -1.06, -0.905, 1.4, 1.535, 0.031, 0.036, True)
        if not self.far:
            for i in range(6):
                y = 1.075 + i * 0.052
                box("letter", -1.05, -0.951, y, y + 0.038, 0.031, 0.035, True)
                box("ink", -0.94, -0.907, y, y + 0.033, 0.031, 0.039, not self.near)
            if self.near:
                for y in np.linspace(1.42, 1.51, 6):
                    box("slate", -1.05, -0.915, y, y + 0.006, 0.036, 0.04, True)

    def mailboxes(self):
        box = self.block
        box("ink", 0.794, 1.167, 0.81, 1.65, 0, 0.034)
        if self.far:
            box("bronze", 0.81, 1.15, 0.83, 1.63, 0.034, 0.038, True)
            return
        for i in range(6):
            y = 0.826 + i * 0.135
            box("bronze", 0.806, 1.155, y, y + 0.129, 0.034, 0.049, not self.near)
            box("slot", 0.835, 1.124, y + 0.077, y + 0.103, 0.049, 0.052, True)
            box("letter", 0.835, 0.939, y + 0.023, y + 0.055, 0.049, 0.052, True)
            if self.near:
                box("silver", 0.83, 1.129, y + 0.103, y + 0.112, 0.049, 0.066)
                box("ink", 1.07, 1.091, y + 0.022, y + 0.044, 0.049, 0.054)

    def grille(self):
        box = self.block
        for x in np.linspace(-0.66, 0.66, 13):
            box(
                "ink",
                x - 0.011,
                x + 0.011,
                self.base + 0.12,
                2.84,
                -0.77,
                -0.744,
                self.far,
            )
        for y in (0.72, 1.86, 2.32):
            box("ink", -0.70, 0.70, y, y + 0.031, -0.744, -0.722, self.far)
        if self.far:
            return
        for x in np.linspace(-0.55, 0.55, 6):
            for y in (1.86, 2.57):
                for sign in (-1, 1):
                    for side in (-1, 1):
                        dx = 0.11 * side
                        pts = [
                            (x, y + 0.18 * sign, -0.716),
                            (x + dx, y, -0.716),
                            (x + dx, y + 0.028 * sign, -0.716),
                            (x, y + 0.208 * sign, -0.716),
                        ]
                        self.face("bronze", pts if side * sign > 0 else pts[::-1])

    def door(self):
        box = self.block
        f = self.frame
        b = self.base
        box("glass", -0.715, 0.715, b + 0.12, 2.89, 0, -0.865, True)
        for x in (-0.716, 0.257, 0.65):
            box(f, x, x + 0.065, b, 2.9, -0.9, -0.802, self.far)
        for y, h in ((b + 0.012, 0.145), (2.48, 0.08), (2.84, 0.06)):
            box(f, -0.715, 0.715, y, y + h, -0.9, -0.8, self.far)
        if self.style == "grille":
            self.grille()
        if self.style == "timber":
            box("wood", -0.656, 0.26, b + 0.15, 2.48, -0.86, -0.803, self.far)
            for y, h in ((0.4, 0.54), (1.06, 1.28)):
                for x in (-0.59, -0.18):
                    box("oak", x, x + 0.364, y, y + h, -0.803, -0.775, self.far)
                    if not self.far:
                        box(
                            "wood",
                            x + 0.028,
                            x + 0.336,
                            y + 0.03,
                            y + h - 0.03,
                            -0.775,
                            -0.758,
                        )
        if self.style == "bronze":
            box(f, -0.71, 0.714, 0.85, 0.89, -0.9, -0.793, self.far)
        if not self.far:
            for x in (-0.48, -0.24, 0, 0.24, 0.48):
                box(f, x, x + 0.018, 2.56, 2.84, -0.86, -0.812)
        metal = "silver" if self.style != "grille" else "bronze"
        if not self.far:
            box("ink", 0.121, 0.224, 0.88, 1.55, -0.81, -0.728)
            box(metal, 0.148, 0.195, 0.895, 0.936, -0.728, -0.714)
            box("slot", 0.168, 0.176, 0.902, 0.928, -0.714, -0.709, True)
        for y in (0.98, 1.45):
            box(metal, 0.153, 0.189, y, y + 0.036, -0.817, -0.665, self.far)
        if self.near:
            self.lathe(
                metal,
                0.171,
                0.952,
                -0.66,
                [(0.001, 0), (0.019, 0.018), (0.019, 0.55), (0.001, 0.568)],
                12,
            )
        else:
            box(metal, 0.152, 0.19, 0.96, 1.51, -0.68, -0.64, self.far)


def main():
    logging.basicConfig(level=logging.INFO)
    atlas()
    for style in STYLES:
        for lod in range(3):
            model = Portal(style, lod)
            model.surround()
            model.intercom()
            model.mailboxes()
            model.door()
            model.save(f"{style}-{lod}")


if __name__ == "__main__":
    main()
