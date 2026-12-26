"""Seeded wall and pavement inserts. Metric surfaces with flush borders."""

import argparse
import logging
import math
from pathlib import Path
from typing import ClassVar

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

from art.technical.rivera.generate import Kit

ROOT = Path(__file__).resolve().parent
TYPES = ("wall", "damp", "rust", "spall", "fissure", "paving", "slab", "patch")
PAVING = TYPES[5:]
W, H = 498, 242
Y, X = np.mgrid[:H, :W]
U, V = X / (W - 1), Y / (H - 1)


def unit(x):
    return np.clip(x, 0, 1)


def field(rng, w, h):
    a = rng.normal(size=(h, w)).astype("f")
    return np.asarray(Image.fromarray(a).resize((W, H), Image.Resampling.BICUBIC))


def crack(rng, ground):
    image = Image.new("L", (W, H))
    pen = ImageDraw.Draw(image)

    def split(a, b, k):
        p, q = a
        x, y = b
        if np.hypot(x - p, y - q) < 7:
            pen.line((a, b), fill=255, width=k)
            return
        bend = rng.normal(0, 0.14)
        m = ((p + x) * 0.5 + (y - q) * bend, (q + y) * 0.5 + (p - x) * bend)
        split(a, m, k)
        split(m, b, k)

    if ground:
        nodes = [(64, 121), (134, 85), (185, 122), (215, 179), (249, 211)]
        branches = [(130, 60), (240, 87), (168, 205)]
    else:
        nodes = [(128, 0), (159, 64), (240, 112), (302, 138), (385, 208)]
        branches = [(93, 99), (297, 51), (279, 181)]
    for i, p in enumerate(nodes[1:]):
        split(nodes[i], p, 3 if i == 0 else 2 if i < 3 else 1)
        if i < 3:
            split(p, branches[i], 1)
    return gaussian_filter(np.asarray(image) / 255.0, 0.46)


def make(kind, seed):
    ground = kind in PAVING
    base = np.random.default_rng(seed + int(ground))
    rng = np.random.default_rng(seed + 31 * TYPES.index(kind))
    fine = base.normal(size=(H, W))
    grain = field(base, 85, 42)
    cloud = field(base, 12, 6)
    coarse = field(rng, 9, 6) + 0.53 * field(rng, 32, 16) + 0.23 * grain + 0.17 * fine
    wet = np.zeros_like(U)
    split = wet.copy()
    repair = wet.copy()
    height = wet.copy()
    if ground:
        col, row = (
            np.minimum(7, (U * 8).astype(int)),
            np.minimum(3, (V * 4).astype(int)),
        )
        tint = base.uniform(-13, 13, (4, 8))[row, col]
        rgb = np.array([177, 163, 144]) + tint[:, :, None]
        seam = np.minimum(abs((U * 8 + 0.5) % 1 - 0.5), abs((V * 4 + 0.5) % 1 - 0.5))
        grooves = np.minimum(
            abs((U * 32 + 0.5) % 1 - 0.5), abs((V * 16 + 0.5) % 1 - 0.5)
        )
        rgb -= ((seam < 0.022) * 55 + (grooves < 0.052) * 22)[:, :, None]
        height -= 0.002 * (seam < 0.022)
    else:
        rgb = np.where(
            (V > 0.76)[:, :, None], [142.0, 135.0, 120.0], [221.0, 202.0, 168.0]
        )
        rgb -= np.exp(-abs(V - 0.76) * 210)[:, :, None] * 41
    rgb += (grain * 5 + fine * 9 + cloud * 4)[:, :, None]
    if kind == "damp":
        front = (V - 0.64) * 5 + coarse * 0.32 + np.sin(U * 11) * 0.26
        wet = unit(front + 0.36) * 0.83
        wet *= 0.75 + 0.25 * unit(0.5 + grain)
        salt = unit(1 - abs(front) * 3) * unit(0.55 + fine * 0.47)
        rgb += salt[:, :, None] * 47
        repair = unit((front - 1.33) * 4 + grain + fine * 0.6)
    if kind == "rust":
        for x, depth, w in [
            (0.2, 0.8, 0.026),
            (0.23, 0.48, 0.012),
            (0.68, 0.66, 0.04),
            (0.73, 0.39, 0.009),
        ]:
            dx = abs(U - x + 0.005 * grain + 0.005 * cloud)
            wet += (
                np.exp(-dx / (w * (1.2 - V)))
                * unit(1.23 - V / depth)
                * (0.8 + 0.18 * coarse)
            )
        wet = unit(wet + unit(0.21 - 0.97 * V + 0.06 * coarse))
    if kind == "spall":
        edge = 1 - ((U - 0.36) / 0.243) ** 2 - ((V - 0.6) / 0.295) ** 2 + 0.39 * coarse
        edge = np.maximum(
            edge,
            0.72 - ((U - 0.79) / 0.092) ** 2 - ((V - 0.32) / 0.14) ** 2 + 0.42 * coarse,
        )
        repair = unit(edge * 9)
        exposed = unit((edge - 0.54) * 6)
        mortar = (abs((V * 12 + 0.5) % 1 - 0.5) < 0.072) | (
            abs((U * 10 + 0.5 + 0.5 * np.floor(V * 12)) % 1 - 0.5) < 0.027
        )
        brick = (
            np.where(mortar[:, :, None], [154, 143, 119], [159, 84, 59])
            + fine[:, :, None] * 16
        )
        rgb = (
            rgb * (1 - repair[:, :, None])
            + (np.array([154, 141, 118]) + fine[:, :, None] * 20) * repair[:, :, None]
        )
        rgb = rgb * (1 - exposed[:, :, None]) + brick * exposed[:, :, None]
        rgb += unit(1 - abs(edge + 0.046) * 11)[:, :, None] * 33
        height -= 0.009 * repair + 0.011 * exposed
    if kind in ("slab", "fissure"):
        split = crack(rng, ground)
        halo = gaussian_filter(split, 3)
        repair = unit(halo * 6 - 0.95 + fine * 0.2) * unit(halo * 15)
        rgb -= halo[:, :, None] * 64
        height -= 0.005 * repair
        wet = unit(halo * 1.5)
    if kind == "patch":
        edge = (
            np.minimum(0.242 - abs(U - 0.621), 0.238 - abs(V - 0.51)) + 0.007 * coarse
        )
        repair = unit(edge * 170)
        border = unit(1 - abs(edge + 0.005) * 93)
        concrete = (
            np.array([137, 133, 123])
            + ((fine * 19) + (grain * 8) + (cloud * 8))[:, :, None]
        )
        rgb = (
            rgb * (1 - repair[:, :, None])
            + concrete * repair[:, :, None]
            - border[:, :, None] * 47
        )
        height -= 0.006 * repair + 0.005 * border
        split = crack(rng, True) * unit(0.4 - U) * 2
    if kind == "damp":
        rgb = (
            rgb * (1 - repair[:, :, None] * 0.6)
            + np.array([95, 89, 62]) * repair[:, :, None] * 0.6
        )
        height -= 0.006 * gaussian_filter(repair, 2)
    stain = [129, 58, 23] if kind == "rust" else [71, 75, 53]
    rgb = rgb * (1 - 0.73 * wet[:, :, None]) + np.array(stain) * 0.73 * wet[:, :, None]
    rgb *= 1 - 0.79 * split[:, :, None]
    height *= unit(np.minimum.reduce([U, 1 - U, V, 1 - V]) * 22)
    gy, gx = np.gradient(gaussian_filter(height, 1.2))
    rgb += np.clip((gx + gy) * 14500, -49, 40)[:, :, None]
    orm = np.zeros((H, W, 3), dtype="uint8")
    orm[:, :, 1] = np.clip(
        204 + np.round((grain * 6 + fine * 4 - 65 * wet + 23 * repair) / 8) * 8, 90, 248
    )
    return (
        np.clip(rgb, 0, 255).astype("uint8"),
        orm,
        (np.stack((wet, split, repair), axis=2) * 255).astype("uint8"),
        height,
    )


class Insert(Kit):
    rects: ClassVar = {
        k: (i % 2 * 512, i // 2 * 256, 512, 256) for i, k in enumerate(TYPES)
    }

    def occlusion(self, a):
        return np.ones(len(a))

    def __init__(self, kind, lod, height):
        super().__init__()
        ground = kind in PAVING
        nx, ny = (
            ((24, 12), (8, 4), (1, 1))[lod]
            if kind in ("damp", "spall", "patch", "slab", "fissure")
            else (1, 1)
        )
        relief = gaussian_filter(height, (2, 6, 0)[lod])

        def point(i, j):
            u, v = i / nx, j / ny
            h = (
                relief[round((1 - v) * (H - 1)), round(u * (W - 1))]
                if 0 < i < nx and 0 < j < ny
                else 0
            )
            x = 2.4 * (u - 0.5)
            return (x, h, 1.2 * (1 - v)) if ground else (x, 1.03 * v, h)

        a, b, _, _ = self.rects[kind]
        for j in range(ny):
            for i in range(nx):
                corners = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                self.face(kind, [point(*p) for p in corners])
                for k, (s, t) in enumerate(corners):
                    uv = (
                        (a + 7.5 + s / nx * (W - 1)) / 1024,
                        (b + 7.5 + (1 - t / ny) * (H - 1)) / 1024,
                    )
                    self.parts[0][k - 4] = (*self.parts[0][k - 4][:6], *uv)


class Broken(Insert):
    """Replace eight interior cells. Coordinates below use 30 cm tile units."""

    def __init__(self, lod, seed):
        Kit.__init__(self)
        self.shades = []
        # Leave the perimeter at grade, with no intact surface under the cavity.
        for l, t, r, b in [(0, 0, 8, 1), (0, 3, 8, 4), (0, 1, 2, 3), (6, 1, 8, 3)]:
            self.quad([(l, b), (r, b), (r, t), (l, t)], 0, 1)
        rim = [(2, 3), (6, 3), (6, 1), (2, 1)]
        self.quad(rim, -0.049, 0.31, False)
        for i, a in enumerate(rim):
            self.edge(a, rim[i - 1], 0, 0, 0.52)
        # Broken faces retain the same tile pattern and mineral aggregate as the atlas.
        pieces = [
            (2, 1, [(0.01, 0.98), (0.19, 0.98), (0.94, 0.02), (0.01, 0.02)]),
            (2, 1, [(0.98, 0.98), (0.98, 0.04), (0.65, 0.52), (0.25, 0.98)]),
            (4, 1, [(0.02, 0.53), (0.35, 0.91), (0.98, 0.04), (0.02, 0.02)]),
            (4, 1, [(0.49, 0.97), (0.98, 0.97), (0.98, 0.13), (0.78, 0.39)]),
            (5, 1, [(0.01, 0.98), (0.99, 0.98), (0.99, 0.01), (0.01, 0.01)]),
            (2, 2, [(0.01, 0.99), (0.99, 0.99), (0.99, 0.01), (0.01, 0.01)]),
            (3, 2, [(0.02, 0.99), (0.95, 0.98), (0.21, 0.22), (0.02, 0.11)]),
            (3, 2, [(0.91, 0.83), (0.97, 0.87), (0.97, 0.02), (0.43, 0.02)]),
            (5, 2, [(0.11, 0.98), (0.98, 0.98), (0.98, 0.02), (0.59, 0.02)]),
        ]
        for i, (x, z, poly) in enumerate(pieces):
            shape = [(x + u, z + v) for u, v in poly]
            h = 0 if i in (4, 5) else -0.004 - 0.003 * (i % 3)
            tilt = 0 if i in (4, 5) else 0.009 * (-1) ** i
            self.piece(shape, h, tilt, 0.98 if h == 0 else 0.81, lod)
        if lod == 2:
            return
        rng = np.random.default_rng(seed + 88)
        for x, z in [(3, 1), (4, 2)]:
            # Jitter within separate cells so loose rubble stays inside each missing tile.
            for n in range(16 if not lod else 4):
                cx = x + 0.125 + 0.25 * (n % 4) + rng.uniform(-0.038, 0.038)
                cz = z + 0.125 + 0.25 * (n // 4) + rng.uniform(-0.038, 0.038)
                radius = rng.uniform(0.019, 0.085)
                angle = rng.uniform(0, math.tau)
                shape = []
                for j in range(4):
                    theta = angle - j * math.pi / 2 + rng.uniform(-0.35, 0.35)
                    r = radius * rng.uniform(0.43, 1)
                    shape.append((cx + r * math.cos(theta), cz + r * math.sin(theta)))
                self.piece(
                    shape,
                    -0.046 + radius * 0.14,
                    0.01,
                    rng.uniform(0.29, 0.86),
                    lod,
                    False,
                )

    def occlusion(self, a):
        return np.asarray(self.shades)

    def quad(self, shape, h, shade, tile=True, tilt=0):
        heights = [h + tilt * (p[0] - shape[0][0]) for p in shape]
        points = [
            (0.3 * x - 1.2, y, 0.3 * z)
            for (x, z), y in zip(shape, heights, strict=True)
        ]
        key = "paving" if tile else "patch"
        self.face(key, points)
        self.shades.extend([shade] * 4)
        a, b, _, _ = self.rects[key]
        for k, (x, z) in enumerate(shape):
            u, v = (
                (x / 8, z / 4)
                if tile
                else (0.41 + 0.105 * (x - 2), 0.29 + 0.21 * (z - 1))
            )
            uv = ((a + 7.5 + u * (W - 1)) / 1024, (b + 7.5 + v * (H - 1)) / 1024)
            self.parts[0][k - 4] = (*self.parts[0][k - 4][:6], *uv)
        return heights

    def edge(self, a, b, ha, hb, shade):
        ax, az = 0.3 * a[0] - 1.2, 0.3 * a[1]
        bx, bz = 0.3 * b[0] - 1.2, 0.3 * b[1]
        self.face(
            "patch",
            [(ax, ha, az), (ax, -0.049, az), (bx, -0.049, bz), (bx, hb, bz)],
            (0.43, 0.81),
        )
        for i, v in enumerate([0.36, 0.54, 0.54, 0.36]):
            vertex = self.parts[0][i - 4]
            self.parts[0][i - 4] = (*vertex[:7], (768 + 7.5 + v * (H - 1)) / 1024)
        self.shades.extend([shade, 0.15, 0.15, shade])

    def piece(self, shape, h, tilt, shade, lod, tile=True):
        heights = self.quad(shape, h, shade, tile, tilt)
        if lod == 2:
            return
        for i, b in enumerate(shape):
            self.edge(shape[i - 1], b, heights[i - 1], heights[i], shade * 0.7)


def generate(output=ROOT, seed=440):
    output.mkdir(parents=True, exist_ok=True)
    maps = {
        key: Image.new("RGB", (1024, 1024)) for key in ("paint", "surface", "masks")
    }
    for kind in TYPES:
        *tiles, height = make(kind, seed)
        x, y, _, _ = Insert.rects[kind]
        for image, tile in zip(maps.values(), tiles, strict=True):
            image.paste(
                Image.fromarray(np.pad(tile, ((7, 7), (7, 7), (0, 0)), mode="edge")),
                (x, y),
            )
        for lod in range(3):
            mesh = Insert(kind, lod, height)
            mesh.output = output
            mesh.save(f"{kind}-{lod}")
    for lod in range(3):
        mesh = Broken(lod, seed)
        mesh.output = output
        mesh.save(f"broken-{lod}")
    for name, image in maps.items():
        if name != "masks":
            image = image.convert("P", palette=Image.Palette.ADAPTIVE)
        image.save(output / f"{name}.png")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed", type=int, default=440)
    parser.add_argument("--output", type=Path, default=ROOT)
    args = parser.parse_args()
    generate(args.output, args.seed)
