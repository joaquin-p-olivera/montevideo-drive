"""Residential balcony components. Run as a module from the repository root."""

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
WIDTH = 4.8
DEPTH = 1.1
AXIS = DEPTH - 0.06
STYLES = ("iron", "glass", "solid")
# Base colour, roughness, metalness.
PALETTE = {
    "concrete": ("c0b5a2", 195, 0),
    "lip": ("ece2cb", 182, 0),
    "tile": ("ac7659", 139, 0),
    "runoff": ("ece2cb", 205, 0),
    "iron": ("284747", 106, 128),
    "silver": ("ccc7ad", 95, 155),
    "wood": ("9f5731", 133, 0),
    "brass": ("c79a5d", 88, 181),
    "glass": ("73b1b2", 44, 0),
    "wall": ("d2bda0", 206, 0),
    "room": ("302729", 199, 0),
    "linen": ("f9e2b6", 222, 0),
    "clay": ("bf583a", 160, 0),
    "leaf": ("578037", 155, 0),
    "fern": ("90a74f", 146, 0),
    "blind": ("e9dbbd", 177, 0),
}


def atlas():
    rng = np.random.default_rng(385)
    y, x = np.mgrid[:256, :256] / 255
    images = [Image.new("RGB", (1024, 1024)) for _ in range(2)]
    for i, (key, (rgb, rough, metal)) in enumerate(PALETTE.items()):
        grain = rng.normal(size=x.shape)
        wash = np.array(
            Image.fromarray(rng.standard_normal((7, 48), dtype="f")).resize((256, 256))
        )
        wear = grain * 1.9 + wash * 2
        if key in ("lip", "concrete", "wall"):
            wear += grain * 6 + wash * 3
            wear -= np.maximum(0, wash) * 32 * (1 - y) ** 2 + 28 * y**8
        if key == "runoff":
            # Narrow mineral trail below the scupper. Clean edges meet the fascia.
            wear -= (
                (83 + wash * 19)
                * np.exp(-(((x - 0.5) / (0.17 + 0.02 * wash)) ** 2))
                * (1 - y)
            )
        if key == "tile":
            wear += grain * 5
            wear -= np.where(((x * 12) % 1 < 0.06) | ((y * 3) % 1 < 0.023), 43, 0)
        if key in ("wood", "iron", "silver"):
            wear -= (21 + wash * 9) * y**8
        if key == "wood":
            wear += 11 * np.sin(145 * y + wash)
        if key == "glass":
            wear = 36 - 77 * y + wash * 1.4
        if key == "linen":
            wear += 22 * np.sin(x * math.tau * 7)
        if key == "blind":
            wear -= 53 * y**12
        color = np.array(list(bytes.fromhex(rgb))) + wear[:, :, None]
        mr = np.stack([x * 0, rough - 0.4 * wear, x * 0 + metal], axis=2)
        for img, data in zip(images, (color, mr), strict=True):
            img.paste(
                Image.fromarray(data.clip(0, 255).astype("B")),
                (i % 4 * 256, i // 4 * 256),
            )
    refine(ROOT, "balconies", Module.rects, *images)
    for img, name in zip(images, ("paint", "surface"), strict=True):
        img.quantize(192, dither=Image.Dither.NONE).save(ROOT / f"{name}.png")


class Module(Kit):
    normal_scale = 0.72
    output = ROOT
    rects: ClassVar = {
        key: (i % 4 * 256, i // 4 * 256, 256, 256) for i, key in enumerate(PALETTE)
    }

    def occlusion(self, a):
        y, z = a[:, 1], a[:, 2]
        depth = np.interp(z, [-0.47, -0.18, 0, 0.48, 1], [0.25, 0.6, 0.75, 0.94, 1])
        return depth * np.interp(y, [-0.18, 0, 0.2, 1.9, 2.3], [0.83, 0.7, 1, 1, 0.6])

    def deck(self, width, lod):
        a, b = -width / 2, width / 2
        box = self.block
        if width == DEPTH:
            box("lip", b - 0.012, b, -0.18, 0, 0, 1.088)
            b -= 0.012
        # Full-depth nose with a recessed 15 mm drip channel under the leading edge.
        if lod == 0:
            box("concrete", a, b, -0.18, -0.015, 0, 1.026)
            box("room", a, b, -0.163, -0.015, 1.026, 1.041)
            box("concrete", a, b, -0.18, -0.015, 1.041, 1.088)
        else:
            box("concrete", a, b, -0.18, -0.015, 0, 1.088)
        box("tile", a, b, -0.015, 0, 0, 1.088)
        b = width / 2
        start = a
        if lod == 0:
            for i in range(1, round(width / 1.2)):
                x = a + 1.2 * i
                box("lip", start, x - 0.004, -0.18, 0, 1.088, DEPTH)
                box("concrete", x - 0.004, x + 0.004, -0.18, 0, 1.088, DEPTH - 0.003)
                start = x + 0.004
        box("lip", start, b, -0.18, 0, 1.088, DEPTH)

    def drain(self, lod):
        self.block("runoff", -0.105, 0.105, -0.18, -0.023, 1.1, 1.105, True)
        self.block("iron", -0.049, 0.049, -0.032, 0, 1.1, 1.16)
        if lod == 0:
            self.block("room", -0.043, 0.043, -0.026, -0.005, 1.16, 1.161, True)

    def railing(self, style, length, z, lod):
        box = self.block
        a, b = -length / 2, length / 2
        near = lod == 0
        metal = "iron" if style != "glass" else "silver"
        rail = "wood" if style == "iron" else metal
        # Chamfered handrail profile, open where it meets the next span.
        if near:
            for angle in np.arange(8) * math.pi / 4:

                def edge(t):
                    return 0.97 + 0.03 * math.sin(t), z + 0.035 * math.cos(t)

                y1, z1 = edge(angle)
                y2, z2 = edge(angle + math.pi / 4)
                self.face(rail, [(a, y1, z1), (b, y1, z1), (b, y2, z2), (a, y2, z2)])
            for x in (a, b):
                box(
                    rail,
                    x - 0.003 if x == b else x,
                    x + 0.003 if x == a else x,
                    0.94,
                    1,
                    z - 0.034,
                    z + 0.034,
                )
        else:
            box(rail, a, b, 0.94, 1, z - 0.034, z + 0.034)
        count = max(1, round(length / 1.2))
        posts = np.linspace(a + 0.03, b - 0.03, count + 1)
        base = 0.76 if style == "solid" else 0
        if style == "solid":
            box("wall", a, b, 0, 0.74, z - 0.056, z + 0.056)
            box("lip", a, b, 0.74, 0.76, z - 0.059, z + 0.059)
        else:
            box(metal, a, b, 0.088, 0.123, z - 0.02, z + 0.02)
        for x in posts:
            box(metal, x - 0.021, x + 0.021, base, 0.96, z - 0.022, z + 0.022)
            if near:
                box(metal, x - 0.03, x + 0.03, base, base + 0.016, z - 0.049, z + 0.049)
                for dz in (-0.036, 0.036):
                    self.lathe(
                        "brass",
                        x,
                        base + 0.016,
                        z + dz,
                        [(0.006, 0), (0.006, 0.007), (0.001, 0.007)],
                        6,
                    )
        for left, right in itertools.pairwise(posts):
            if style == "glass":
                # Two faces for views from either end of the balcony.
                x0, x1 = left + 0.02, right - 0.02
                points = [(x0, 0.12, z), (x1, 0.12, z), (x1, 0.95, z), (x0, 0.95, z)]
                self.face("glass", points)
                self.face("glass", points[::-1])
                if near:
                    for x in (x0, x1):
                        for y in (0.19, 0.84):
                            box(
                                "silver",
                                x - 0.018,
                                x + 0.018,
                                y,
                                y + 0.035,
                                z - 0.012,
                                z + 0.012,
                            )
            if style == "iron":
                bars = max(2, round((right - left) / 0.115))
                for x in np.linspace(left, right, bars + 1)[1:-1]:
                    if lod == 0:
                        self.lathe("iron", x, 0.12, z, [(0.011, 0), (0.011, 0.833)], 6)
                    elif lod == 1:
                        box(
                            "iron", x - 0.011, x + 0.011, 0.12, 0.95, z - 0.01, z + 0.01
                        )
                    else:
                        quad = [
                            (x - 0.011, 0.12, z),
                            (x + 0.011, 0.12, z),
                            (x + 0.011, 0.95, z),
                            (x - 0.011, 0.95, z),
                        ]
                        self.face("iron", quad)
                        self.face("iron", quad[::-1])

    def screen(self, _lod):
        box = self.block
        for z in (0.03, 0.94):
            box("iron", -0.023, 0.023, 0, 1.86, z - 0.023, z + 0.023)
        for y in (0.1, 1.82):
            box("iron", -0.022, 0.022, y, y + 0.04, 0.05, 0.92)
        for i in range(14):
            y = 0.15 + i * 0.12
            # Keep the same blade angle even in the distant silhouette.
            points = [
                (-0.043, y, 0.05),
                (-0.043, y, 0.92),
                (0.043, y + 0.091, 0.92),
                (0.043, y + 0.091, 0.05),
            ]
            self.face("wood", points)
            self.face("wood", points[::-1])

    def door(self, state, lod):
        box = self.block
        far = lod == 2
        for x in (-0.75, 0.69):
            box("wall", x, x + 0.06, 0, 2.3, -0.46, 0)
        box("wall", -0.69, 0.69, 2.23, 2.3, -0.46, 0)
        box("room", -0.70, 0.70, 0, 2.25, 0, -0.455, True)
        for x in (-0.69, -0.025, 0.64):
            box("silver", x, x + 0.05, 0, 2.24, -0.2, -0.104, far)
        for y in (0, 2.175):
            box("silver", -0.69, 0.69, y, y + 0.055, -0.21, -0.1, far)
        box("glass", -0.66, 0.66, 0.04, 2.2, 0, -0.18, True)
        gap = (0.28, 0.14, 0.06)[state]
        for left, right in [(-0.69, -gap), (gap, 0.69)]:
            steps = 24 if lod == 0 else 1
            for i in range(steps):

                def point(k, y, steps=steps, left=left, right=right):
                    t = k / steps
                    return (
                        left + (right - left) * t,
                        y,
                        -0.334 + 0.019 * math.sin(10 * math.pi * t),
                    )

                self.face(
                    "linen",
                    [
                        point(i, 0.04),
                        point(i + 1, 0.04),
                        point(i + 1, 2.24),
                        point(i, 2.24),
                    ],
                    (i / steps, (i + 1) / steps),
                )
        if lod == 0:
            box("brass", 0.039, 0.06, 0.91, 1.17, -0.15, -0.096)
        bottom = (2.05, 1.16, 0.065)[state]
        if far:
            box("blind", -0.69, 0.69, bottom, 2.225, 0, -0.05, True)
        else:
            for y in np.arange(bottom, 2.22, 0.06):
                box("blind", -0.69, 0.69, y, min(y + 0.06, 2.23), 0, -0.05, True)
        box("iron", -0.69, 0.69, bottom - 0.027, bottom, -0.08, -0.042, far)

    def planter(self, lod):
        n = (16, 9, 6)[lod]
        self.lathe(
            "clay",
            0,
            0,
            0,
            [(0.12, 0), (0.169, 0.29), (0.19, 0.29), (0.19, 0.34), (0.164, 0.34)],
            n,
        )
        self.lathe("room", 0, 0, 0, [(0.166, 0.32), (0.001, 0.32)], n)
        for i in range((25, 13, 7)[lod]):
            angle = i * 2.4
            out = np.array([math.cos(angle), 0, math.sin(angle)])
            width = np.array([-out[2], 0, out[0]]) * (0.048 if lod == 0 else 0.071)
            root = np.array([0, 0.31, 0])
            tip = (
                root
                + out * (0.16 + 0.15 * abs(math.sin(i)))
                + [0, 0.19 + 0.31 * abs(math.cos(i * 4)), 0]
            )
            mid = (root + tip) * 0.5
            points = [root, mid + width, tip, mid - width]
            key = "fern" if i % 3 == 0 else "leaf"
            self.face(key, points)
            self.face(key, points[::-1])


def main():
    logging.basicConfig(level=logging.INFO)
    atlas()
    for lod in range(3):
        for style in STYLES:
            front = Module()
            front.deck(WIDTH, lod)
            front.railing(style, WIDTH, AXIS, lod)
            front.save(f"{style}-{lod}")
            end = Module()
            end.railing(style, AXIS, 0, lod)
            end.save(f"return-{style}-{lod}")
        corner = Module()
        corner.deck(DEPTH, lod)
        corner.save(f"corner-{lod}")
        for state in range(3):
            door = Module()
            door.door(state, lod)
            door.save(f"door-{state}-{lod}")
        for name in ("screen", "planter", "drain"):
            accessory = Module()
            getattr(accessory, name)(lod)
            accessory.save(f"{name}-{lod}")


if __name__ == "__main__":
    main()
