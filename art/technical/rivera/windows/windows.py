"""Generate the residential components. Run as a module from the repository root."""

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
# sRGB, roughness, metalness. Shared by all families and all detail levels.
FINISH = {
    "aluminium": ("c4c4b8", 95, 154),
    "wood": ("8e4d2b", 155, 0),
    "iron": ("304442", 111, 110),
    "gasket": ("221f1c", 200, 0),
    "stucco": ("d2c3ac", 212, 0),
    "sill": ("ada597", 182, 0),
    "bronze": ("bd8444", 94, 180),
    "room": ("30272a", 242, 0),
    "glass": ("83aec9", 39, 0),
    "linen": ("eadabb", 234, 0),
    "sage": ("89a199", 228, 0),
    "clay": ("b7765a", 215, 0),
    "ivory": ("d4c9af", 178, 0),
    "slate": ("74837e", 165, 0),
    "cedar": ("a5704d", 171, 0),
    "shade": ("403732", 220, 0),
}
FAMILIES = ("aluminium", "wood", "iron")
SHUTTERS = ("ivory", "cedar", "slate")
DROPS = (2, 11, 23)


def atlas():
    rng = np.random.default_rng(53)
    y, x = np.mgrid[:256, :256] / 255
    images = [Image.new("RGB", (1024, 1024)) for _ in range(2)]
    for i, (key, (rgb, rough, metal)) in enumerate(FINISH.items()):
        grain = rng.normal(size=x.shape)
        n = np.array(
            Image.fromarray(rng.standard_normal((7, 37), dtype="f")).resize((256, 256))
        )
        edge = np.minimum(x, 1 - x)
        delta = grain * 1.6 + n * 2
        if key in ("sill", "stucco"):
            delta = (
                grain * 10
                + n * 5
                - (38 + 14 * n) * np.exp(-edge * 13)
                - (32 + 13 * n) * y**6
            )
        if key in ("wood", "cedar"):
            delta += 9 * np.sin(246 * y + 2 * n) + n * 7
        if key in ("linen", "clay", "sage"):
            delta += (
                22 * np.sin(12 * math.pi * x + 0.5 * y) + grain * 3 - 32 * (1 - y) ** 6
            )
        if key in SHUTTERS:
            delta -= 57 * y**12 + 35 * np.exp(-edge * 18)
        if key in FAMILIES:
            delta -= (27 + n * 6) * y**9
        if key == "glass":
            delta = 36 - 74 * y + n * 2
        color = np.array(list(bytes.fromhex(rgb))) + delta[:, :, None]
        surface = np.stack((x * 0, rough - delta * 0.33, x * 0 + metal), axis=2)
        for img, data in zip(images, (color, surface)):
            img.paste(
                Image.fromarray(data.clip(0, 255).astype("B")),
                (i % 4 * 256, i // 4 * 256),
            )
    refine(ROOT, "windows", Window.rects, *images)
    for img, name in zip(images, ("paint", "surface")):
        img.quantize(256, dither=Image.Dither.NONE).save(ROOT / f"{name}.png")


class Window(Kit):
    normal_scale = 0.72
    output = ROOT
    rects: ClassVar = {
        key: (i % 4 * 256, i // 4 * 256, 256, 256) for i, key in enumerate(FINISH)
    }

    def occlusion(self, a):
        x, y, z = a[:, :3].T
        depth = np.interp(z, [-0.48, -0.24, -0.08, 0, 0.1], [0.22, 0.52, 0.78, 0.94, 1])
        return (
            depth
            * np.interp(y, [0, 0.15, 1.15, 1.4], [0.62, 1, 1, 0.55])
            * np.interp(abs(x), [0, 0.62, 0.75], [1, 1, 0.74])
        )

    def curtain(self, key, left, right, steps):
        def point(i, top):
            t = i / steps
            wave = math.sin(t * math.tau * 5) if steps > 2 else 0
            return (
                left + (right - left) * t,
                1.34 if top else 0.047 + 0.009 * wave,
                -0.33 + 0.018 * wave,
            )

        for i in range(steps):
            self.face(
                key,
                [
                    point(i, False),
                    point(i + 1, False),
                    point(i + 1, True),
                    point(i, True),
                ],
                u_span=(i / steps, (i + 1) / steps),
            )

    def blind(self, key, count, lod):
        low = 1.345 - count * 0.056
        if lod == 2:
            self.block(key, -0.7, 0.7, low, 1.345, 0, -0.042, True)
        else:
            for i in range(count):
                y = low + i * 0.056
                profile = (
                    [
                        (-0.049, y),
                        (-0.037, y + 0.012),
                        (-0.034, y + 0.048),
                        (-0.049, y + 0.056),
                    ]
                    if lod == 0
                    else [(-0.041, y), (-0.041, y + 0.056)]
                )
                for (z, b), (back, t) in itertools.pairwise(profile):
                    self.face(
                        key,
                        [(-0.7, b, z), (0.7, b, z), (0.7, t, back), (-0.7, t, back)],
                    )
        self.block("gasket", -0.7, 0.7, low - 0.016, low, -0.065, -0.029, lod == 2)


def build(family, state, lod):
    w = Window()
    box = w.block
    near, far = lod == 0, lod == 2
    index = FAMILIES.index(family)
    # Recess, cast stone sill and lower drip.
    for l, r in [(-0.75, -0.703), (0.703, 0.75)]:
        box("stucco", l, r, 0, 1.4, -0.5, 0)
    box("stucco", -0.703, 0.703, 1.345, 1.4, -0.5, 0)
    box("sill", -0.786, 0.786, -0.066, 0, -0.5, 0.095)
    if near:
        box("shade", -0.77, 0.77, -0.072, -0.065, 0.046, 0.063)
        box("sill", -0.786, 0.786, -0.018, 0.009, 0.083, 0.104)
    box("room", -0.704, 0.704, 0, 1.35, 0, -0.48, True)
    box("shade", -0.704, 0.704, 0, 0.026, -0.48, -0.19)
    # A separate glazed plane lets curtain folds move relative to the frame.
    gap = (0.23, 0.115, 0.04)[state]
    offset = (index - 1) * 0.07
    cloth = ("linen", "sage", "clay")[(index + state) % 3]
    for a, b in [(-0.703, offset - gap), (offset + gap, 0.703)]:
        w.curtain(cloth, a, b, (28, 1, 1)[lod])
    box("glass", -0.695, 0.695, 0.025, 1.337, 0, -0.198, True)
    for l, r in [(-0.703, -0.641), (0.641, 0.703), (-0.033, 0.033)]:
        box(family, l, r, 0, 1.345, -0.215, -0.121, far)
        if near:
            box(family, l + 0.009, r - 0.009, 0.01, 1.335, -0.122, -0.108)
            for x in [l, r]:
                box("gasket", x - 0.004, x + 0.004, 0.025, 1.32, -0.198, -0.166)
    for y in (0, 1.28):
        box(family, -0.703, 0.703, y, y + 0.065, -0.2, -0.119, far)
    if family != "aluminium":
        for y in [0.94] if family == "wood" else [0.45, 0.9]:
            box(family, -0.65, 0.65, y, y + 0.025, -0.19, -0.144, far)
    if family == "iron":
        for x in [-0.335, 0.335]:
            box(family, x - 0.012, x + 0.012, 0.06, 1.28, -0.191, -0.15, far)
    for x in (-0.69, 0.69):
        box(family, x - 0.016, x + 0.016, 0, 1.35, -0.112, -0.015, far)
        if near:
            box("gasket", x - 0.006, x + 0.006, 0.005, 1.34, -0.016, -0.013)
            for y in (0.08, 0.66, 1.29):
                box("bronze", x - 0.005, x + 0.005, y, y + 0.01, -0.015, -0.01)
    if near:
        for y in (0.56, 0.716):
            box("bronze", 0.009, 0.024, y, y + 0.017, -0.116, -0.068)
        box("bronze", 0.008, 0.025, 0.56, 0.733, -0.07, -0.056)
    w.blind(SHUTTERS[index], DROPS[state], lod)
    w.save(f"{family}-{state}-{lod}")


def main():
    logging.basicConfig(level=logging.INFO)
    atlas()
    for args in itertools.product(FAMILIES, range(3), range(3)):
        build(*args)


if __name__ == "__main__":
    main()
