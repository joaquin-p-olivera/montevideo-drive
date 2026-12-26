"""Complete shop bays for street-level validation. Coordinates in metres, +Z faces out."""

import itertools
import logging
import math
from pathlib import Path
from typing import ClassVar

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from art.technical.rivera.generate import Kit
from art.technical.rivera.interiors import interiors as old

ROOT = Path(__file__).resolve().parent
# Label, small line, enamel colour, joinery, entrance on right, shutter drop.
SHOPS = {
    "market": (
        "LA ESQUINA",
        "ALMACÉN   /   FRUTAS Y VERDURAS",
        "21483b",
        "jade",
        False,
        0.18,
    ),
    "pharmacy": (
        "FARMACIA",
        "DEL PARQUE    +    PERFUMERÍA",
        "186767",
        "mint",
        True,
        0,
    ),
    "bakery": (
        "La Espiga",
        "PANADERÍA     •     CONFITERÍA",
        "843625",
        "wine",
        False,
        0.35,
    ),
    "cafe": ("EL CEIBO", "CAFÉ BAR      •      MERIENDAS", "432e28", "oak", True, 0),
    "fashion": ("ORILLA", "I N D U M E N T A R I A", "282d32", "iron", False, 0.49),
}
SWATCHES = {**old.COLORS, "glass": "616966", "linen": "b6a48e"}
RECTS = {name: (0, i * 96, 1024, 96) for i, name in enumerate(SHOPS)}
RECTS.update(
    {name: (i % 5 * 204, 480 + i // 5 * 84, 204, 84) for i, name in enumerate(SWATCHES)}
)
RECTS.update(
    {
        name: (i % 2 * 512, 816 + i // 2 * 104, 512, 104)
        for i, name in enumerate(old.STRIPS)
    }
)


# Split the last swatch into linen and a hanging door sign.
RECTS["linen"] = (816, 732, 62, 84)
RECTS["open"] = (878, 732, 142, 84)


def atlas(output):
    rng = np.random.default_rng(471)
    paint = Image.new("RGB", (1024, 1024))
    surface = Image.new("RGB", paint.size, (0, 175, 0))
    source = Image.open(old.ROOT / "paint.png").convert("RGB")
    for key, (x, y, w, h) in RECTS.items():
        metal = key in ("iron", "steel", "gold")
        rough = 65 if key == "glass" else 110 if metal else 151 if key in SHOPS else 201
        surface.paste((0, rough, 175 if metal else 0), (x, y, x + w, y + h))
        if key in SHOPS:
            title, sub, color, *_ = SHOPS[key]
            tile = Image.new("RGB", (w, h), "#" + color)
            d = ImageDraw.Draw(tile)
            serif = key in ("bakery", "cafe")
            face = (
                "DejaVuSerif-BoldItalic"
                if key == "bakery"
                else "DejaVuSerif-Bold"
                if serif
                else "DejaVuSans-Bold"
            )
            font = ImageFont.truetype(
                "/usr/share/fonts/truetype/dejavu/" + face + ".ttf", 60
            )
            d.text((297, 46), title, font=font, fill="#fff3d6", anchor="mm")
            d.line((557, 21, 557, 74), fill="#d5ab6c", width=3)
            d.text((782, 47), sub, font=old.font(22), fill="#fff0d0", anchor="mm")
            for yy in (12, 83):
                d.line((20, yy, 1004, yy), fill="#d9b980", width=2)
        elif key == "open":
            tile = Image.new("RGB", (w, h), "#72261c")
            d = ImageDraw.Draw(tile)
            d.rectangle((10, 11, 131, 72), outline="#efdfad", width=3)
            d.text((71, 41), "ABIERTO", font=old.font(21), fill="#fff1cf", anchor="mm")
        elif key in old.STRIPS or key in ("daily", "cold", "tile"):
            l, t, sw, sh = old.RECTS[key]
            tile = source.crop((l, t, l + sw, t + sh)).resize((w, h))
        else:
            tile = Image.new("RGB", (w, h), "#" + SWATCHES[key])

        # Layer broad stains, fibre and fine grain. Keep the glass neutral.
        def field(width, height, w=w, h=h):
            return np.array(
                Image.fromarray(
                    rng.standard_normal((height, width)).astype("f")
                ).resize((w, h), Image.Resampling.BICUBIC)
            )

        noise = field(w, h) * 3 + field(14, 8) * 4
        if key in ("oak", "honey", "loaf"):
            noise += field(5, 72) * 13
        if key in ("cream", "tile", "linen"):
            noise += field(70, 34) * 6 + field(60, 3) * 4
        if key in ("iron", "steel") or key in SHOPS:
            noise += field(w, 4) * 4
            noise[rng.random((h, w)) < 0.005] += 43
        if key == "glass":
            noise = np.linspace(9, -21, h)[:, None]
        tile = np.asarray(tile, dtype=float) + noise[:, :, None]
        paint.paste(Image.fromarray(np.clip(tile, 0, 255).astype("uint8")), (x, y))
    paint.save(output / "paint.png", compress_level=9)
    surface.save(output / "surface.png", compress_level=9)


class Bay(old.Room):
    rects: ClassVar = RECTS
    window_posts = (-0.54, 1.8)
    pull_finish = "steel"

    def __init__(self, shop, lod, drop=None):
        Kit.__init__(self)
        self.lod = lod
        self.n = (12, 8, 6)[lod]
        _, _, _, self.trim, self.right, default = SHOPS[shop]
        self.drop = default if drop is None else drop
        if not 0 <= self.drop <= 0.95:
            raise ValueError("Shutter must stay above the display")
        self.box("tile", 0, 0.015, -1.69, 5, 0.03, 3.38)
        self.box("cream", 0, 1.38, -3.36, 5, 2.76, 0.04)
        self.box(self.trim, 0, 1.02, -3.31, 4.98, 2.02, 0.04)
        self.box("cream", 0, 2.79, -1.69, 5, 0.06, 3.38)
        for s in (-1, 1):
            self.box("cream", s * 2.6, 1.8, -1.69, 0.2, 3.6, 3.38)
            self.box("dark", s * 2.6, 0.17, 0.009, 0.2, 0.34, 0.018)
        getattr(self, shop)()
        for x in (-0.34, 1.56):
            self.lamp(x, -1.12)
        self.front(shop)
        self.display(shop)

    def face(self, key, points, u_span=(0, 1)):
        # Change the handedness of the bay without reversing the printed goods.
        if self.right:
            points = [(-x, y, z) for x, y, z in (points[i] for i in (1, 0, 3, 2))]
        super().face(key, points, u_span)

    def occlusion(self, a):
        x, y, z = a[:, :3].T
        x = -x if self.right else x
        ao = (0.56 + 0.44 * np.minimum(1, y * 2.7)) * (
            1 - 0.58 * np.clip(-z / 3.4, 0, 1)
        )
        ao *= 0.79 + 0.21 * np.clip(a[:, 4] + a[:, 5], 0, 1)
        for cx in (-1.88, -0.34, 1.56):
            ao += 0.25 * np.exp(
                -((x - cx) ** 2 + (y - 1.85) ** 2 * 0.6 + (z + 1) ** 2) * 1.55
            )
        return np.clip(ao, 0.17, 1)

    def front(self, shop):
        box = self.box
        trim = self.trim
        box("cream", 0, 3.21, -0.5, 5, 0.78, 1)
        box("iron", 0, 3.09, 0.039, 5.04, 0.55, 0.078)
        self.card(shop, 0, 2.86, 0.080, 4.96, 0.46)
        box("dark", 0, 3.41, 0.092, 5.12, 0.054, 0.20)
        box("steel", 0, 2.79, 0.084, 5.08, 0.048, 0.19)
        # Recessed doorway, transom, stone threshold and brass pull.
        door = -1.87
        box("linen", door, 0.04, -0.3, 1.26, 0.02, 0.66)
        for x in (-2.45, -1.29):
            box(trim, x, 1.405, -0.35, 0.1, 2.71, 0.70)
            box("light", x, 1.405, 0.009, 0.026, 2.71, 0.018)
        for y, h in ((0.15, 0.20), (2.27, 0.10), (2.71, 0.10)):
            box(trim, door, y, -0.61, 1.06, h, 0.085)
        self.card("glass", door, 0.25, -0.636, 1.06, 1.97)
        self.card("glass", door, 2.32, -0.636, 1.06, 0.34)
        box("light", door, 2.63, -0.27, 0.72, 0.034, 0.09)
        box(self.pull_finish, -2.21, 1.13, -0.50, 0.036, 0.67, 0.045)
        if self.lod < 2:
            for y in (0.84, 1.42):
                box("iron", -2.21, y, -0.564, 0.032, 0.03, 0.14)
            for y in (1.51, 1.55):
                self.card("cream", door, y, -0.627, 1.04, 0.013)
            box("dark", door, 0.037, -1.05, 0.91, 0.014, 0.62)
            self.card("open", door, 1.72, -0.61, 0.46, 0.205)
            for sign in (-1, 1):
                self.beam(
                    "iron",
                    (door + sign * 0.18, 1.925, -0.615),
                    (door, 2.18, -0.62),
                    0.009,
                )
                box("iron", door + sign * 0.511, 1.235, -0.605, 0.038, 1.97, 0.062)
            box("steel", door, 0.061, -0.015, 1.06, 0.022, 0.064)
        self.canopy(shop)
        # Window and plinth. One large, uninterrupted centre pane.
        box("dark", 0.63, 0.23, -0.48, 3.74, 0.4, 0.92)
        box("linen", 0.63, 0.46, -0.48, 3.74, 0.06, 1.00)
        self.card("glass", 0.63, 0.49, -0.17, 3.74, 2.25)
        for x in (-1.2, 2.46):
            box(trim, x, 1.625, -0.12, 0.08, 2.27, 0.2)
        for y in (0.535, 2.70):
            box(trim, 0.63, y, -0.125, 3.58, 0.09, 0.18)
        if self.lod < 2:
            for x in self.window_posts:
                box("iron", x, 1.62, -0.137, 0.027, 2.08, 0.071)
            for x in np.arange(-0.7, 2.4, 0.53):
                self.card("steel", x, 0.03, -0.018, 0.006, 0.397)
        if self.drop:
            bottom = 2.76 - self.drop
            box("iron", 0.63, 2.76 - self.drop / 2, -0.015, 3.72, self.drop, 0.065)
            box("steel", 0.63, bottom, 0.015, 3.73, 0.044, 0.08)
            if self.lod < 2:
                for y in np.arange(bottom + 0.04, 2.75, 0.064):
                    box("steel", 0.63, y, 0.024, 3.69, 0.012, 0.014)

    def canopy(self, shop):
        if shop == "pharmacy":
            # Two-sided blade sign visible along the street.
            for y in (2.70, 3.19):
                self.box("iron", 2.54, y, 0.38, 0.075, 0.045, 0.78)
            for h, d in ((0.60, 0.2), (0.2, 0.60)):
                self.box("jade", 2.54, 2.95, 0.71, 0.13, h, d)
                for side in (-1, 1):
                    self.box(
                        "white",
                        2.54 + side * 0.07,
                        2.95,
                        0.71,
                        0.012,
                        h - 0.065,
                        d - 0.065,
                    )
        elif shop in ("market", "cafe"):
            outer = 0.92 if shop == "cafe" else 0.66
            start = -2.49 if shop == "cafe" else -1.21
            color = "wine" if shop == "cafe" else "jade"
            strips = 17 if shop == "cafe" else 13
            step = (2.49 - start) / strips
            for i in range(strips):
                key = color if i % 2 == 0 else "linen"
                x = start + i * step
                self.face(
                    key,
                    [
                        (x, 2.54, outer),
                        (x + step, 2.54, outer),
                        (x + step, 2.77, 0.10),
                        (x, 2.77, 0.10),
                    ],
                )
                self.face(
                    key,
                    [
                        (x, 2.77, 0.10),
                        (x + step, 2.77, 0.10),
                        (x + step, 2.54, outer),
                        (x, 2.54, outer),
                    ],
                )
                self.card(
                    key,
                    x + step / 2,
                    2.425 if not self.lod else 2.41,
                    outer,
                    step,
                    0.115 if not self.lod else 0.13,
                )
                if not self.lod:
                    for j in range(6):

                        def edge(k, x=x):
                            return (
                                x + step * k / 6,
                                2.41 - 0.060 * math.sin(k * math.pi / 6),
                                outer,
                            )

                        a, b = edge(j), edge(j + 1)
                        self.face(
                            key, [a, b, (b[0], 2.425, outer), (a[0], 2.425, outer)]
                        )
            for x in (start + 0.03, 2.46):
                self.beam("iron", (x, 2.26, 0), (x, 2.54, outer), 0.034)
            self.box(
                "iron", (start + 2.49) / 2, 2.53, outer - 0.03, 2.49 - start, 0.04, 0.04
            )
        elif shop == "fashion":
            for x in (-1.7, 0, 1.7):
                self.beam("iron", (x, 3.46, 0.01), (x, 3.46, 0.45), 0.028)
                self.vessel(
                    "iron", [(0.125, 3.31), (0.08, 3.40), (0.04, 3.47)], (x, 0, 0.45)
                )
                self.vessel("light", [(0.07, 3.293), (0.09, 3.307)], (x, 0, 0.45))

    def garment(self, x, z, base, key, skirt=False):
        # Elliptical tailor's form, flared hem and a narrow standing collar.
        n = (12, 8, 6)[self.lod]
        profile = [
            (0, 0.31 if skirt else 0.23),
            (0.38, 0.16),
            (0.63, 0.224),
            (0.74, 0.205),
            (0.80, 0.074),
        ]
        if self.lod == 2:
            profile = [profile[i] for i in (0, 2, 4)]

        def vertex(i, ring):
            h, w = ring
            t = math.tau * i / n
            ripple = 1 + 0.055 * math.sin(t * 5) * (1 - h)
            return (
                x + w * math.sin(t) * ripple,
                base + h,
                z + w * 0.55 * math.cos(t) * ripple,
            )

        for a, b in itertools.pairwise(profile):
            for i in range(n):
                self.face(
                    key,
                    [vertex(i, a), vertex(i + 1, a), vertex(i + 1, b), vertex(i, b)],
                )
        self.vessel("linen", [(0.074, 0.795), (0.065, 0.89)], (x, base, z), sides=n)
        if self.lod < 2:
            for s in (-1, 1):
                self.beam(
                    key,
                    (x + s * 0.18, base + 0.68, z),
                    (x + s * 0.285, base + 0.445, z),
                    0.12,
                    0.135,
                )
            self.vessel("dark", [(0.172, 0.365), (0.171, 0.41)], (x, base, z), sides=n)
            if not self.lod:
                for y in (0.49, 0.55, 0.61, 0.67):
                    self.box("gold", x, base + y, z + 0.126, 0.014, 0.014, 0.012)

    def fashion(self):
        self.counter(-0.37, -2.57, 1.43)
        self.shelves(1.44, -3.05, 1.63, "linen", 5)
        for i in range(5):
            for j in range(3):
                self.box(
                    ("blue", "wine", "cream", "jade")[(i + j) % 4],
                    0.94 + j * 0.5,
                    0.411 + i * 0.335,
                    -2.91,
                    0.43,
                    0.16,
                    0.31,
                )
        for x in (-1.9, -1.26):
            self.garment(x, -2.89, 0.85, "wine" if x < -1.5 else "linen")
            self.box("gold", x, 1.766, -2.89, 0.018, 0.056, 0.018)
        self.box("gold", -1.58, 1.79, -2.89, 1.5, 0.04, 0.04)

    def display(self, shop):
        if shop == "fashion":
            for x, y, color in ((-0.2, 0.86, "wine"), (1.30, 1.04, "blue")):
                self.box("oak", x, 0.60, -0.63, 0.81, 0.22, 0.56)
                self.vessel(
                    "gold",
                    [(0.155, 0.71), (0.155, 0.74), (0.023, 0.75), (0.023, y)],
                    (x, 0, -0.63),
                )
                self.garment(x, -0.63, y, color, x < 0)
            return
        if shop == "market":
            for j, key in enumerate(("red", "gold", "jade")):
                x = -0.60 + j * 1.14
                self.box("oak", x, 0.67, -0.66, 1.05, 0.36, 0.56)
                if self.lod == 2:
                    self.box(key, x, 0.89, -0.66, 0.96, 0.08, 0.46)
                else:
                    for i in range(6):
                        for row in range(2 if not self.lod else 1):
                            self.vessel(
                                key,
                                [(0.04, 0), (0.079, 0.066), (0.043, 0.129)],
                                (x - 0.415 + i * 0.166, 0.85, -0.51 - row * 0.19),
                                sides=6,
                            )
                    for y in (0.61, 0.735, 0.86):
                        self.box("honey", x, y, -0.378, 1.05, 0.073, 0.026)
            return
        if shop == "pharmacy":
            self.box("steel", -0.22, 2.627, -0.48, 0.023, 0.265, 0.023)
            for w, h in ((0.63, 0.205), (0.204, 0.63)):
                self.box("jade", -0.22, 2.19, -0.48, w, h, 0.08)
                self.card("white", -0.22, 2.19 - h * 0.42, -0.433, w * 0.84, h * 0.84)
            for i in range(3):
                x = 0.48 + 0.51 * i
                y = 0.85 + 0.18 * i
                self.box("mint", x, (y + 0.49) / 2, -0.70, 0.45, y - 0.49, 0.42)
                self.card("care", x, y, -0.62, 0.42, 0.19)
                if not self.lod:
                    for dx in (-0.114, 0, 0.114):
                        self.vessel(
                            "white",
                            [(0.049, 0), (0.049, 0.17), (0.022, 0.20)],
                            (x + dx, y, -0.55),
                            sides=8,
                        )
                        self.box("jade", x + dx, y + 0.22, -0.55, 0.042, 0.04, 0.042)
        elif shop == "bakery":
            self.box("oak", 0.58, 0.605, -0.665, 3.27, 0.23, 0.51)
            self.bread(-0.24, -0.66, 0.72)
            self.bread(1.39, -0.66, 0.72)
            self.card("daily", 0.58, 0.535, -0.404, 0.94, 0.164)
        else:
            self.box("oak", 0.64, 0.845, -0.49, 3.46, 0.064, 0.45)
            for x in (-0.55, 0.46, 1.45):
                self.vessel("white", [(0.117, 0.877), (0.123, 0.895)], (x, 0, -0.48))
                self.vessel("white", [(0.049, 0.896), (0.074, 0.998)], (x, 0, -0.48))
                if not self.lod:
                    self.vessel("dark", [(0.064, 0.998), (0.064, 1.001)], (x, 0, -0.48))
            for x in (-0.98, 2.26):
                self.box("iron", x, 0.66, -0.49, 0.038, 0.34, 0.038)


def generate(output=ROOT):
    output.mkdir(parents=True, exist_ok=True)
    atlas(output)
    for shop in SHOPS:
        for lod in range(3):
            model = Bay(shop, lod)
            model.output = output
            model.save(f"{shop}-{lod}")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    generate()
