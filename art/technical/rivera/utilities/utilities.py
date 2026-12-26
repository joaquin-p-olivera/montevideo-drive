"""Original wall-mounted utility kit. Metres, Y up, Z toward the street."""

import itertools
import logging
import math
from pathlib import Path
from typing import ClassVar

import numpy as np
from art.technical.rivera.generate import Kit
from PIL import Image

ROOT = Path(__file__).resolve().parent
TYPES = ("split", "aged", "pipe", "foot", "head", "span", "box")
FINISH = {
    "enamel": ("e1dfcf", 148, 12),
    "old": ("c7b897", 181, 20),
    "steel": ("929994", 106, 148),
    "dark": ("232b2a", 168, 46),
    "fan": ("4b5959", 121, 90),
    "wire": ("292629", 178, 0),
    "pvc": ("c3bbaa", 176, 0),
    "clamp": ("635f55", 156, 123),
    "blue": ("347a80", 152, 16),
    "ochre": ("d08037", 156, 28),
    "coil": ("3b4646", 144, 80),
    "copper": ("b06841", 127, 162),
    "insulation": ("c6bfaa", 211, 0),
    "motor": ("798280", 137, 103),
    "vent": ("b9bbb0", 161, 27),
    "baked": ("cdcec0", 153, 28),
}


def atlas():
    rng = np.random.default_rng(400)
    y, x = (np.mgrid[:256, :256] - 7) / 242
    maps = [Image.new("RGB", (1024, 1024)) for _ in range(2)]
    for i, (key, (rgb, rough, metal)) in enumerate(FINISH.items()):
        grain = rng.normal(size=x.shape)
        flow = np.asarray(
            Image.fromarray(rng.normal(size=(5, 56)).astype("f")).resize((256, 256))
        )
        wear = grain * 2.8 + flow * 2 - 19 * y**8
        if key in ("old", "pvc", "clamp", "steel"):
            wear -= np.maximum(0, flow) * (8 + 17 * y**4)
        if key in ("coil", "vent"):
            wear -= np.where((y * 20) % 1 < 0.47, 31 if key == "coil" else 83, 0)
        color = np.array(list(bytes.fromhex(rgb))) + wear[:, :, None]
        if key in ("old", "clamp", "steel"):
            oxide = flow + grain * 0.4 + 2 * y**10
            color[oxide > (2.15 if key == "old" else 2.85)] = [136, 76, 43]
        if key == "baked":
            r = np.hypot(x - 0.5, y - 0.5)
            mask = r < 0.473
            color[mask] = [49, 58, 59]
            color[mask & (((r * 15) % 1 < 0.24) | (r < 0.1))] = [149, 153, 142]
        mr = np.stack([x * 0, rough - 0.5 * wear, x * 0 + metal], axis=2)
        for img, data in zip(maps, (color, mr), strict=True):
            img.paste(
                Image.fromarray(data.clip(0, 255).astype("B")),
                (i % 4 * 256, i // 4 * 256),
            )
    for img, name in zip(maps, ("paint", "surface"), strict=True):
        img.quantize(144, dither=Image.Dither.NONE).save(ROOT / f"{name}.png")


class Utility(Kit):
    output = ROOT
    rects: ClassVar = {
        k: (i % 4 * 256, i // 4 * 256, 256, 256) for i, k in enumerate(FINISH)
    }

    def __init__(self, lod):
        super().__init__()
        self.lod = lod
        self.near = lod == 0
        self.far = lod == 2

    def occlusion(self, a):
        return np.interp(a[:, 2], [0, 0.06, 0.18, 0.39], [0.48, 0.72, 0.96, 1])

    def tube(self, key, path, radius, axis=(1, 0, 0), sides=None):
        """Sweep open rings along a path perpendicular to a fixed radial axis."""
        n = sides or (10, 7, 4)[self.lod]
        path = np.array(path, dtype=float)
        angles = np.arange(n) * math.tau / n
        rings = []
        for i, p in enumerate(path):
            direction = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
            if abs(p[2]) < 1e-8:
                # The tangent of a wall penetration is perpendicular to the facade.
                direction = np.array([0.0, 0.0, np.sign(direction[2])])
            if axis == (0, 0, 1) and i in (0, len(path) - 1):
                direction = np.array(
                    [1.0, 0.0, 0.0]
                )  # Flush joins between cable spans.
            normal = np.cross(direction, axis)
            normal /= np.linalg.norm(normal)
            rings.append(
                p
                + radius
                * (np.outer(np.cos(angles), axis) + np.outer(np.sin(angles), normal))
            )
        for first, last in itertools.pairwise(rings):
            for j in range(n):
                self.face(key, [first[j - 1], first[j], last[j], last[j - 1]])

    def grille(self, finish):
        box = self.block
        cx, cy = -0.104, 0.275
        if self.far:
            box("baked", cx - 0.225, cx + 0.225, cy - 0.225, cy + 0.225, 0, 0.384, True)
            return
        n = 32 if self.near else 16

        def polar(a, r, z):
            return (cx + r * math.cos(a), cy + r * math.sin(a), z)

        def band(key, r1, z1, r2, z2):
            for i in range(n):
                a, b = i * math.tau / n, (i + 1) * math.tau / n
                self.face(
                    key,
                    [
                        polar(a, r1, z1),
                        polar(b, r1, z1),
                        polar(b, r2, z2),
                        polar(a, r2, z2),
                    ],
                )

        # Raised intake ring with a shadowed throat and swept blades.
        band(finish, 0.231, 0.38, 0.221, 0.406)
        band(finish, 0.221, 0.406, 0.209, 0.406)
        band("dark", 0.209, 0.406, 0.209, 0.381)
        band("dark", 0.21, 0.381, 0.001, 0.381)
        for i in range(5):
            a = i * math.tau / 5
            self.face(
                "fan",
                [
                    polar(a, 0.04, 0.386),
                    polar(a + 0.32, 0.196, 0.386),
                    polar(a + 0.96, 0.184, 0.387),
                    polar(a + 0.67, 0.04, 0.387),
                ],
            )
        band("motor", 0.05, 0.389, 0.001, 0.389)
        if self.near:
            for r in (0.073, 0.108, 0.143, 0.178):
                band("steel", r + 0.003, 0.408, r - 0.003, 0.408)
        for i in range(8 if self.near else 4):
            a = i * math.tau / (8 if self.near else 4)
            self.face(
                finish,
                [
                    polar(a - 0.1, 0.037, 0.41),
                    polar(a - 0.019, 0.217, 0.41),
                    polar(a + 0.019, 0.217, 0.41),
                    polar(a + 0.1, 0.037, 0.41),
                ],
            )
        band(finish, 0.048, 0.412, 0.001, 0.412)

    def condenser(self, old):
        box = self.block
        finish = "old" if old else "enamel"
        box(finish, -0.4, 0.4, 0, 0.55, 0.08, 0.38)
        box("clamp", 0.168, 0.174, 0.012, 0.535, 0.38, 0.383, True)
        box("ochre" if old else "blue", 0.215, 0.357, 0.385, 0.422, 0.38, 0.387, True)
        if not self.far:
            box("vent", 0.216, 0.36, 0.076, 0.28, 0.38, 0.385, True)
            self.face(
                "coil",
                [
                    (-0.402, 0.035, 0.097),
                    (-0.402, 0.035, 0.344),
                    (-0.402, 0.511, 0.344),
                    (-0.402, 0.511, 0.097),
                ],
            )
            box("steel", -0.402, 0.402, 0.537, 0.55, 0.075, 0.384)
        for x in (-0.27, 0.27):
            box("clamp", x - 0.022, x + 0.022, -0.045, 0, 0, 0.391)
            if not self.far:
                box("steel", x - 0.028, x + 0.028, -0.20, 0.086, 0, 0.019)
                self.tube(
                    "clamp", [(x, -0.178, 0.015), (x, -0.033, 0.288)], 0.014, sides=4
                )
        if self.near:
            for x in (-0.368, 0.193, 0.378):
                for y in (0.034, 0.515):
                    box(
                        "steel", x - 0.006, x + 0.006, y - 0.006, y + 0.006, 0.38, 0.389
                    )
        self.grille(finish)
        if not self.far:
            box("clamp", 0.482, 0.578, 0.095, 0.254, 0, 0.018)
        for dy, r, key in [(0, 0.021, "insulation"), (0.069, 0.009, "copper")]:
            if self.far and dy:
                continue
            path = [
                (0.395, 0.14 + dy, 0.215),
                (0.461, 0.14 + dy, 0.215),
                (0.512, 0.14 + dy, 0.181),
                (0.53, 0.14 + dy, 0.126),
                (0.53, 0.14 + dy, 0),
            ]
            self.tube(key, path, r, (0, 1, 0))

    def strap(self, y):
        box = self.block
        box("clamp", -0.042, 0.042, y - 0.03, y + 0.03, 0, 0.093)
        if not self.far:
            self.lathe(
                "steel",
                0,
                y,
                0.102,
                [(0.053, -0.02), (0.063, -0.014), (0.063, 0.014), (0.053, 0.02)],
                12 if self.near else 8,
            )
        if self.near:
            box("clamp", -0.08, 0.08, y - 0.012, y + 0.012, 0.09, 0.114)
            for x in (-0.072, 0.072):
                box("steel", x - 0.006, x + 0.006, y - 0.006, y + 0.006, 0.112, 0.122)

    def downpipe(self, ground):
        top = 3.6 if ground else 3
        path = [(0, 0, 0.102), (0, top, 0.102)]
        if ground:
            # Rounded shoe at the plinth and offset around the projecting garage cornice.
            path = [
                (0, 0.262 - 0.102 * math.cos(t), 0.102 * math.sin(t))
                for t in np.linspace(0, math.pi / 2, (7, 5, 4)[self.lod])
            ]
            path.extend(
                [
                    (0, 2.29, 0.102),
                    (0, 2.34, 0.115),
                    (0, 2.45, 0.207),
                    (0, 2.50, 0.22),
                    (0, 2.69, 0.22),
                    (0, 2.74, 0.207),
                    (0, 2.85, 0.115),
                    (0, 2.9, 0.102),
                    (0, top, 0.102),
                ]
            )
        self.tube("pvc", path, 0.055)
        for h in (0.61, top - 0.44):
            self.strap(h)
        if not self.far:
            self.lathe(
                "pvc",
                0,
                top,
                0.102,
                [(0.055, -0.123), (0.061, -0.1), (0.061, -0.008), (0.055, 0)],
                12 if self.near else 8,
            )
        if ground:
            self.block("clamp", -0.091, 0.091, 0.064, 0.256, 0, 0.02)

    def head(self):
        path = [(0, 0, 0.102)]
        path.extend(
            (0, 0.088 + 0.102 * math.sin(t), 0.102 * math.cos(t))
            for t in np.linspace(0, math.pi / 2, (7, 5, 4)[self.lod])
        )
        self.tube("pvc", path, 0.055)
        self.block("steel", -0.108, 0.108, 0.092, 0.29, 0, 0.039)

    def span(self):
        box = self.block
        count = (12, 8, 4)[self.lod]
        for i in range(1 if self.far else 2):
            path = []
            for t in np.linspace(0, 1, count + 1):
                path.append(
                    (
                        3.6 * (t - 0.5),
                        0.048 * i - 4 * t * (1 - t) * (0.12 + 0.02 * i),
                        0.217,
                    )
                )
            self.tube(
                "wire",
                path,
                0.011 if i == 0 else 0.007,
                (0, 0, 1),
                sides=6 if self.near else 4,
            )
        for x in (-1.77, 1.77):
            box("clamp", x - 0.025, x + 0.025, -0.022, 0.068, 0, 0.225)
            if self.near:
                box("steel", x - 0.029, x + 0.029, -0.027, 0.073, 0.205, 0.237)

    def junction(self):
        box = self.block
        box("clamp", -0.14, 0.14, -0.39, -0.137, 0, 0.11)
        box("pvc", -0.148, 0.148, -0.38, -0.148, 0.11, 0.129)
        box("ochre", -0.055, 0.055, -0.252, -0.224, 0.129, 0.132, True)
        for x in (-0.066, 0.066):
            # The tap sits one sixth into the run. Offset each clamp to the main cable.
            t = 1 / 6 + x / 3.6
            anchor = 0.12 * (5 / 9 - 4 * t * (1 - t))
            if not self.far:
                box(
                    "clamp",
                    x - 0.015,
                    x + 0.015,
                    anchor - 0.017,
                    anchor + 0.017,
                    0.20,
                    0.234,
                )
            self.tube(
                "wire",
                [
                    (x, anchor, 0.216),
                    (x, -0.042, 0.201),
                    (x, -0.065, 0.112),
                    (x, -0.087, 0.065),
                    (x, -0.14, 0.065),
                ],
                0.009,
            )
        if self.near:
            for x in (-0.126, 0.126):
                for y in (-0.362, -0.166):
                    box(
                        "steel",
                        x - 0.005,
                        x + 0.005,
                        y - 0.005,
                        y + 0.005,
                        0.129,
                        0.135,
                    )

    def build(self, kind):
        if kind in ("split", "aged"):
            self.condenser(kind == "aged")
        elif kind in ("pipe", "foot"):
            self.downpipe(kind == "foot")
        elif kind == "box":
            self.junction()
        elif kind == "head":
            self.head()
        else:
            self.span()


def main():
    logging.basicConfig(level=logging.INFO)
    atlas()
    for kind in TYPES:
        for lod in range(3):
            mesh = Utility(lod)
            mesh.build(kind)
            mesh.save(f"{kind}-{lod}")


if __name__ == "__main__":
    main()
