"""Street-facing shop interiors for the Rivera shell, in metres."""

import logging
from pathlib import Path
from typing import ClassVar

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from art.technical.rivera.generate import Kit
from art.technical.rivera.roofs.roofs import Roof

ROOT = Path(__file__).resolve().parent
SHOPS = {
    "market": ("ALMACÉN   •   LA ESQUINA", "236654"),
    "pharmacy": ("FARMACIA   +   DEL PARQUE", "147477"),
    "bakery": ("PANADERÍA   •   LA ESPIGA", "99432b"),
    "cafe": ("EL CEIBO   /   CAFÉ BAR", "57322a"),
}
COLORS = {
    "cream": "f0dfbb",
    "tile": "c9b9a4",
    "dark": "342c2c",
    "iron": "282d31",
    "oak": "a86739",
    "honey": "d49655",
    "loaf": "e6a447",
    "light": "fff1bf",
    "steel": "a3acab",
    "jade": "236654",
    "wine": "973327",
    "white": "ecf0e8",
    "mint": "7cc6b3",
    "blue": "27608d",
    "red": "cc4331",
    "gold": "e9b234",
}
STRIPS = ("groceries", "care", "drinks", "menu")
RECTS = {k: (0, i * 96, 1024, 96) for i, k in enumerate(SHOPS)}
RECTS.update(
    {k: (i % 4 * 256, 384 + i // 4 * 112, 256, 112) for i, k in enumerate(COLORS)}
)
RECTS.update(
    {k: (i % 2 * 512, 832 + i // 2 * 96, 512, 96) for i, k in enumerate(STRIPS)}
)


# Two small cards share the former plain blue swatch with the register screen.
RECTS["blue"] = (256, 720, 64, 112)
RECTS["cold"] = (320, 720, 192, 54)
RECTS["daily"] = (320, 774, 192, 58)
COLORS.update(cold="8f2e1d", daily="402e22")


def font(size):
    return ImageFont.truetype(
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", size
    )


def atlas(output):
    rng = np.random.default_rng(446)
    paint = Image.new("RGB", (1024, 1024))
    surface = paint.copy()
    for key, (x, y, w, h) in RECTS.items():
        color = SHOPS[key][1] if key in SHOPS else COLORS.get(key, "342c2c")
        tile = Image.new("RGB", (w, h), "#" + color)
        d = ImageDraw.Draw(tile)
        if key in SHOPS:
            for cx, label in zip(
                (277, 747), SHOPS[key][0].split("   ")[::2], strict=True
            ):
                d.text((cx, 45), label, font=font(49), fill="#fff3cd", anchor="mm")
            for a in [22, 955]:
                for b in (42, 50):
                    d.line((a, b, a + 46, b), fill="#e4ba74", width=3)
        if key in ("daily", "cold"):
            d.text(
                (96, h / 2),
                "PAN DEL DÍA" if key == "daily" else "BEBIDAS",
                font=font(21 if key == "daily" else 25),
                fill="#fff3cc",
                anchor="mm",
            )
        if key == "menu":
            for i, t in enumerate(
                ("CAFÉ   •   CORTADO   •   TÉ", "TOSTADOS    /    MEDIALUNAS")
            ):
                d.text(
                    (256, 29 + i * 37), t, font=font(24), fill="#ffeac4", anchor="mm"
                )
        elif key in STRIPS:
            for i in range(14):
                a = 8 + i * 35.5
                tint = [
                    "#e8ddba",
                    "#cb5a37",
                    "#e7a934",
                    "#438675",
                    "#5390ab",
                    "#ae3937",
                ][(i // 2 + i // 5) % 6]
                top = int(rng.integers(12, 30))
                if key == "drinks":
                    d.rectangle((a + 11, 10, a + 22, 30), fill=tint)
                    d.rounded_rectangle((a + 3, 23, a + 30, 90), 9, fill=tint)
                    d.rectangle((a + 1, 44, a + 32, 64), fill="#ffebcd")
                else:
                    d.rectangle(
                        (a, top, a + 32, 90), fill="white" if key == "care" else tint
                    )
                    d.rectangle(
                        (a, top + 6, a + 32, top + 20),
                        fill=tint if key == "care" else "#fff4d9",
                    )
                    d.rectangle((a + 5, top + 29, a + 26, top + 34), fill="#3c5f65")
                    d.rectangle(
                        (a + 4, 78, a + 28, 84),
                        fill=tint if key == "care" else "#ecbd52",
                    )
        if key == "tile":
            for i in range(9):
                d.line((7 + i * 30.25, 0, 7 + i * 30.25, h), fill="#84796d", width=2)
            for i in range(6):
                d.line((0, 7 + i * 19.6, w, 7 + i * 19.6), fill="#84796d", width=2)
        noise = rng.normal(0, 3, (h, w))
        if key in ("oak", "honey", "loaf"):
            noise += np.asarray(
                Image.fromarray(rng.normal(0, 10, (79, 6)).astype("f")).resize(
                    (w, h), Image.Resampling.BICUBIC
                )
            )
        rgb = np.asarray(tile, dtype=float) + np.round(noise[:, :, None] / 5) * 5
        paint.paste(Image.fromarray(np.clip(rgb, 0, 255).astype("uint8")), (x, y))
        metal = key in ("iron", "steel", "gold")
        surface.paste(
            (0, 114 if metal else 192, 164 if metal else 0), (x, y, x + w, y + h)
        )
    for name, image in (("paint", paint), ("surface", surface)):
        image.convert("P", palette=Image.Palette.ADAPTIVE).save(output / f"{name}.png")


class Room(Kit):
    rects: ClassVar = RECTS
    vessel = Roof.vessel
    beam = Roof.beam

    def __init__(self, shop, lod):
        super().__init__()
        self.lod = lod
        self.n = (12, 8, 6)[lod]
        self.trim = {
            "market": "jade",
            "pharmacy": "mint",
            "bakery": "wine",
            "cafe": "oak",
        }[shop]
        self.box("tile", 0, 0.015, -2.17, 5, 0.03, 2.34)
        self.box("cream", 0, 1.38, -3.36, 5, 2.76, 0.04)
        for side in (-1, 1):
            self.box("cream", side * 2.515, 1.38, -2.17, 0.05, 2.76, 2.34)
        self.box("cream", 0, 2.78, -2.17, 5, 0.04, 2.34)
        self.box(self.trim, 0, 1.04, -3.31, 4.98, 2.02, 0.04)
        self.card(shop, 0.62, 2.28, -0.296, 3.72, 0.4)
        self.box(self.trim, 0.62, 2.709, -0.34, 3.72, 0.053, 0.087)
        self.box("dark", 0.62, 0.455, -0.729, 3.72, 0.03, 0.542)
        getattr(self, shop)()
        for x in (-0.34, 1.56):
            self.lamp(x, -1.12)

    def occlusion(self, a):
        return (0.72 + 0.28 * np.minimum(1, a[:, 1] * 2)) * (
            1 - 0.20 * np.clip(-a[:, 2] / 3.4, 0, 1)
        )

    def box(self, key, x, y, z, w, h, d):
        self.block(
            key, x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2
        )

    def card(self, key, x, b, z, w, h):
        self.block(key, x - w / 2, x + w / 2, b, b + h, z - 0.001, z, True)

    def lamp(self, x, z):
        if self.lod == 2:
            self.box("light", x, 2.055, z, 0.34, 0.096, 0.17)
            return
        self.beam("iron", (x, 2.19, z), (x, 2.76, z), 0.019)
        self.vessel(
            self.trim, [(0.192, 2.045), (0.17, 2.116), (0.039, 2.21)], (x, 0, z)
        )
        self.vessel("light", [(0.056, 1.984), (0.077, 2.044)], (x, 0, z))

    def shelves(self, x, z, w, key, rows=5):
        h = 0.335 * rows + 0.31
        self.box("dark", x, 0.03 + h / 2, z - 0.16, w, h, 0.07)
        self.box(self.trim, x, 0.156, z, w, 0.252, 0.4)
        for s in (-1, 1):
            self.box(self.trim, x + s * (w - 0.04) / 2, 0.03 + h / 2, z, 0.04, h, 0.4)
        for row in range(rows):
            b = 0.28 + 0.335 * row
            self.card(key, x, b + 0.027, z + 0.09, w - 0.086, 0.295)
            if self.lod < 2:
                self.box("cream", x, b, z, w, 0.038, 0.433)
                self.box(self.trim, x, b, z + 0.222, w, 0.042, 0.02)
                if not self.lod:
                    for dx in (-0.32, 0.04, 0.32):
                        self.card(
                            "light", x + dx * w, b - 0.012, z + 0.235, 0.089, 0.023
                        )
        self.box("white", x, h + 0.05, z, w, 0.048, 0.43)

    def fridge(self, x, z):
        self.box("iron", x, 1.054, z - 0.19, 0.93, 2.048, 0.18)
        for s in (-1, 1):
            self.box("red", x + s * 0.435, 1.054, z, 0.06, 2.048, 0.6)
        self.box("wine", x, 0.143, z, 0.86, 0.226, 0.58)
        self.box("red", x, 1.95, z, 0.87, 0.268, 0.59)
        self.card("cold", x, 1.863, z + 0.299, 0.73, 0.147)
        for i in range(4):
            y = 0.278 + i * 0.385
            self.card("drinks", x, y, z + 0.083, 0.806, 0.35)
            if self.lod < 2:
                self.box("steel", x, y - 0.012, z, 0.808, 0.026, 0.48)
            if not self.lod:
                for j in range(6):
                    a = x + (j - 2.5) * 0.127
                    self.vessel(
                        ("jade", "red", "gold")[j // 2],
                        [
                            (0.048, y),
                            (0.048, y + 0.209),
                            (0.023, y + 0.258),
                            (0.023, y + 0.305),
                        ],
                        (a, 0, z + 0.158),
                        sides=6,
                    )
                    self.card("cream", a, y + 0.072, z + 0.208, 0.084, 0.074)
        if self.lod < 2:
            self.box("steel", x + 0.331, 1.05, z + 0.32, 0.034, 0.58, 0.052)
            for y in (0.08, 0.13, 0.18):
                self.card("iron", x, y, z + 0.296, 0.71, 0.021)

    def counter(self, x, z, w):
        self.box("dark", x, 0.105, z, w - 0.08, 0.15, 0.58)
        self.box(self.trim, x, 0.58, z, w, 0.82, 0.624)
        self.box("cream", x, 1.027, z, w + 0.083, 0.077, 0.71)
        self.box("iron", x - 0.19, 1.145, z, 0.366, 0.156, 0.269)
        if self.lod < 2:
            self.box("steel", x - 0.19, 1.3, z, 0.046, 0.165, 0.044)
            self.box("dark", x - 0.19, 1.435, z, 0.372, 0.239, 0.041)
            self.card("blue", x - 0.19, 1.348, z + 0.023, 0.324, 0.17)
            self.card("gold", x, 0.85, z + 0.316, w, 0.034)
            if not self.lod:
                self.card("mint", x - 0.19, 1.443, z + 0.026, 0.224, 0.036)
                for i in range(3):
                    self.box(
                        "white", x + 0.16 + i * 0.113, 1.14, z, 0.095, 0.149, 0.127
                    )

    def market(self):
        for x in (-1.5, 0.05, 1.6):
            self.shelves(x, -3.075, 1.5, "groceries")
        self.fridge(1.85, -1.89)
        self.counter(-0.36, -1.52, 1.38)
        self.shelves(0.912, -1.344, 0.827, "groceries", 3)

    def pharmacy(self):
        for x in (-1.58, 0.02, 1.62):
            self.shelves(x, -3.069, 1.51, "care", 6)
        self.counter(1.42, -1.649, 1.75)
        self.shelves(-0.43, -1.31, 1.396, "care", 4)
        if not self.lod:
            for i in range(6):
                x = -0.88 + i * 0.18
                self.vessel(
                    "white",
                    [(0.053, 1.724), (0.053, 1.871), (0.034, 1.902)],
                    (x, 0, -1.3),
                    sides=8,
                )
                self.vessel(
                    "jade", [(0.035, 1.902), (0.035, 1.936)], (x, 0, -1.3), sides=8
                )
        for w, h in [(0.56, 0.17), (0.17, 0.56)]:
            self.box("jade", 1.45, 0.592, -1.329, w, h, 0.014)
        if self.lod < 2:
            for w, h in [(0.42, 0.125), (0.125, 0.42)]:
                self.box("white", 1.45, 0.592, -1.318, w, h, 0.008)

    def bread(self, x, z, y):
        if self.lod == 2:
            self.box("loaf", x, y + 0.061, z, 1.44, 0.122, 0.284)
            return
        for i in range(5):
            cx = x + (i - 2) * 0.295
            self.vessel(
                "loaf" if i % 2 else "honey",
                [(0.047, 0), (0.099, 0.062), (0.099, 0.32), (0.048, 0.382)],
                (cx, y + 0.098, z - 0.191),
                (0, 0, 1),
                sides=8 if not self.lod else 4,
            )
            if not self.lod:
                for dz in [-0.067, 0.058]:
                    self.beam(
                        "cream",
                        (cx - 0.054, y + 0.183, z + dz),
                        (cx + 0.054, y + 0.183, z + dz + 0.043),
                        0.014,
                    )

    def bakery(self):
        self.counter(-0.38, -1.67, 1.405)
        for x, z in [(1.44, -1.46), (-0.39, -2.924), (1.422, -2.924)]:
            self.box("oak", x, 0.34, z, 1.656, 0.62, 0.563)
            for side in (-1, 1):
                self.box("gold", x + side * 0.79, 1.123, z, 0.033, 0.96, 0.526)
            for i in range(3):
                y = 0.67 + i * 0.337
                self.box("dark", x, y - 0.018, z, 1.628, 0.036, 0.513)
                if not self.lod and z > -2 and i == 1:
                    for j in range(3):
                        cx = x + (j - 1) * 0.483
                        self.vessel(
                            "honey",
                            [
                                (0.065, 0),
                                (0.098, 0.062),
                                (0.098, 0.336),
                                (0.065, 0.408),
                            ],
                            (cx - 0.204, y + 0.098, z + 0.047),
                            (1, 0, 0),
                            10,
                        )
                        for dx in (-0.09, 0.0, 0.09):
                            self.beam(
                                "cream",
                                (cx + dx - 0.028, y + 0.19, z + 0.056),
                                (cx + dx + 0.028, y + 0.135, z + 0.135),
                                0.017,
                            )
                elif self.lod == 0 or z > -2:
                    self.bread(x, z, y)
                else:
                    self.box("loaf", x, y + 0.069, z, 1.47, 0.138, 0.29)
            self.box("oak", x, 1.628, z, 1.66, 0.061, 0.58)
        self.card("daily", 1.44, 0.2, -1.174, 1.26, 0.305)

    def cafe(self):
        self.counter(0.53, -2.644, 3.315)
        self.card("menu", 0.53, 1.57, -3.28, 2.55, 0.602)
        self.box("steel", 1.42, 1.283, -2.647, 0.74, 0.434, 0.46)
        if self.lod < 2:
            self.box("iron", 1.42, 1.264, -2.406, 0.664, 0.264, 0.026)
            self.box("steel", 1.42, 1.1, -2.352, 0.706, 0.05, 0.163)
            for x in (1.26, 1.58):
                self.box("dark", x, 1.374, -2.362, 0.128, 0.073, 0.115)
                self.box("gold", x, 1.334, -2.34, 0.037, 0.062, 0.051)
                self.vessel(
                    "white", [(0.042, 1.125), (0.064, 1.22)], (x, 0, -2.354), sides=6
                )
        for x in (-0.344, 1.554):
            z = -1.35
            self.vessel("oak", [(0.385, 0.785), (0.385, 0.848)], (x, 0, z))
            self.vessel(
                "iron",
                [(0.246, 0.03), (0.246, 0.074), (0.048, 0.122), (0.048, 0.785)],
                (x, 0, z),
            )
            for s in (-1, 1):
                a = x + s * 0.585
                self.box("oak", a, 0.48, z, 0.36, 0.06, 0.384)
                self.box("wine", a, 0.726, z - 0.17, 0.367, 0.422, 0.051)
                for dx in (-0.145, 0.145):
                    for dz in (-0.14, 0.14):
                        self.beam(
                            "iron",
                            (a + dx, 0.03, z + dz),
                            (a + dx, 0.45, z + dz),
                            0.029,
                        )
                if self.lod < 2:
                    self.vessel(
                        "white",
                        [(0.045, 0.848), (0.063, 0.948)],
                        (x + s * 0.18, 0, z),
                        sides=8,
                    )
                    self.vessel(
                        "dark",
                        [(0.054, 0.948), (0.054, 0.95)],
                        (x + s * 0.18, 0, z),
                        sides=8,
                    )


def generate(output=ROOT):
    output.mkdir(parents=True, exist_ok=True)
    atlas(output)
    for shop in SHOPS:
        for lod in range(3):
            room = Room(shop, lod)
            room.output = output
            room.save(f"{shop}-{lod}")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    generate()
