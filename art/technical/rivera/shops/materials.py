"""One detailed PBR set for four neighbouring commercial bays."""

import numpy as np
from PIL import Image, ImageDraw

from ..grocer import materials as base
from ..grocer.materials import GILT, IVORY, label

SIGNS = {
    "pharmacy": "095552",
    "bakery": "702d1b",
    "cafe": "351f1b",
    "fashion": "17222a",
}
COLORS = {
    "cream": "b8aa8f",
    "tile": "b6a588",
    "dark": "352721",
    "iron": "303034",
    "oak": "784629",
    "honey": "bd7535",
    "loaf": "cc8536",
    "steel": "a29787",
    "jade": "175046",
    "wine": "853423",
    "mint": "418580",
    "glass": "445557",
    "plinth": "363233",
    "linen": "d2b990",
    "awning": "902f23",
    "panel": "66402d",
    "denim": "2f4960",
    "wool": "943629",
    "pleat": "dbc59d",
    "straw": "dfb258",
}
CARDS = {
    "open": ("782a20", "ABIERTO", "P A S E"),
    "hours": ("eeddb6", "HORARIO", "8 a 20 h"),
    "daily": ("42291c", "PAN DEL DÍA", "AL HORNO"),
    "loaves": ("f4dfb6", "FLAUTAS", "$ 55"),
    "rolls": ("f4dfb6", "BIZCOCHOS", "$ 95"),
    "coffee": ("56291d", "CAFÉ", "MOLIDO"),
    "brunch": ("18251f", "MERIENDA", "$ 250"),
    "offer": ("792018", "HASTA", "30 %"),
    "collection": ("e1cc9e", "NUEVA", "COLECCIÓN"),
    "cosmetic": ("22494a", "CUIDADO", "DE LA PIEL"),
    "sun": ("d97932", "SOLAR", "FPS 50"),
    "soap": ("426678", "JABÓN", "NEUTRO"),
}
SMALL = {"white": "f1ebd9", "gold": "c99749", "blue": "38566c", "light": "fff1c5"}
RECTS = {name: (0, i * 96, 1024, 96) for i, name in enumerate(SIGNS)}
for i, key in enumerate(("care", "care_alt", "menu", "wheat")):
    RECTS[key] = (i % 2 * 512, 384 + i // 2 * 104, 512, 104)
for i, key in enumerate(COLORS):
    RECTS[key] = (i % 5 * 204, 592 + i // 5 * 72, 204, 72)
for i, key in enumerate((*CARDS, *SMALL)):
    RECTS[key] = (i % 8 * 128, 880 + i // 8 * 72, 128, 72)
FINISHES = {
    **dict.fromkeys(SIGNS, "market"),
    "mint": "jade",
    "wine": "jade",
    "loaf": "gold",
    "straw": "gold",
    "denim": "linen",
    "wool": "linen",
    "pleat": "linen",
}


def sign(d, key):
    if key == "pharmacy":
        d.rectangle((18, 19, 2029, 172), outline="#bdd9bf", width=4)
        for x in (127, 1920):
            d.rectangle((x - 51, 78, x + 51, 114), fill=IVORY)
            d.rectangle((x - 18, 45, x + 18, 147), fill=IVORY)
        label(d, 657, 94, "FARMACIA", 144, "#fffde5")
        label(d, 1493, 71, "DEL PARQUE", 72)
        label(d, 1493, 135, "P E R F U M E R Í A", 34, "#b7d9c3")
    elif key == "bakery":
        for y in (23, 169):
            d.line((29, y, 2019, y), fill=GILT, width=5)
        for x, word in ((318, "PANADERÍA"), (1715, "CONFITERÍA")):
            label(d, x, 97, word, 63, IVORY, "SerifCondensed-Bold")
        for x in (646, 1400):
            d.polygon([(x, 61), (x + 18, 96), (x, 131), (x - 18, 96)], fill=GILT)
        label(d, 1028, 100, "La Espiga", 123, "#361a15", "Serif-BoldItalic")
        label(d, 1024, 95, "La Espiga", 123, IVORY, "Serif-BoldItalic")
    elif key == "cafe":
        d.rounded_rectangle((19, 18, 2028, 173), 29, outline=GILT, width=4)
        for x, text in ((307, "CAFÉ BAR"), (1720, "MERIENDAS")):
            d.line((x - 172, 48, x + 172, 48), fill=GILT, width=3)
            d.line((x - 172, 143, x + 172, 143), fill=GILT, width=3)
            label(d, x, 96, text, 54, GILT)
        label(d, 1024, 94, "E L   C E I B O", 116, IVORY, "SerifCondensed-Bold")
    else:
        label(d, 720, 95, "O R I L L A", 125, "#f2dfbc", "Serif")
        label(d, 1586, 97, "INDUMENTARIA", 53, GILT)
        d.line((1260, 41, 1260, 151), fill=GILT, width=3)
    for x in (43, 2004):
        for y in (41, 150):
            d.ellipse((x - 5, y - 5, x + 5, y + 5), fill="#b29b70")


def cartons(d, rng):
    x = 16
    while x < 960:
        w = int(rng.integers(36, 78))
        top = int(rng.integers(24, 82))
        tint = rng.choice(
            ["#276364", "#ae5637", "#517599", "#547043", "#c18632", "#733f63"]
        )
        for _ in range(int(rng.integers(2, 6))):
            if x + w > 1012:
                return
            d.rectangle((x, top, x + w - 4, 191), fill="#dedbd1")
            d.rectangle((x, top, x + w - 4, top + 22), fill=tint)
            d.rectangle((x, 156, x + w - 4, 172), fill=tint)
            label(d, x + w / 2, top + 43, "+", 22, tint)
            for i in range(3):
                d.line(
                    (x + 6, top + 62 + i * 6, x + w - 14, top + 62 + i * 6),
                    fill="#67817a",
                    width=2,
                )
            x += w


def graphic(key, w, h, rng):
    if key in ("tile", "plinth", "panel"):
        return base.graphic(key, w, h, rng)
    color = {**SIGNS, **COLORS, **SMALL}.get(key, "1e2721")
    if key in CARDS:
        color = CARDS[key][0]
    tile = Image.new("RGB", (w, h), "#" + color)
    d = ImageDraw.Draw(tile)
    if key in SIGNS:
        sign(d, key)
    elif key in CARDS:
        _, a, b = CARDS[key]
        ink = "#442817" if key in ("hours", "collection", "loaves", "rolls") else IVORY
        d.rectangle((18, 18, 237, 125), outline=ink, width=3)
        label(d, 128, 49, a, 29, ink)
        label(
            d,
            128,
            94,
            b,
            43 if key in ("offer", "loaves", "rolls", "brunch") else 25,
            ink,
            "Serif-Bold",
        )
    elif key.startswith("care"):
        cartons(d, rng)
    elif key == "menu":
        d.rectangle((18, 19, 1006, 188), outline=GILT, width=3)
        for x, a, b in (
            (266, "Café  ·  Cortado", "Tostados"),
            (757, "Té  ·  Chocolate", "Medialunas"),
        ):
            label(d, x, 65, a, 45, IVORY, "Serif-Italic")
            label(d, x, 140, b, 48, GILT, "Serif-Italic")
    elif key == "wheat":
        label(d, 505, 104, "Pan de masa madre", 74, IVORY, "Serif-BoldItalic")
        for x in (84, 936):
            d.line((x, 35, x, 184), fill=GILT, width=5)
            for i in range(4):
                y = 50 + i * 27
                for side in (-1, 1):
                    d.line((x, y + 15, x + side * 25, y - 4), fill=GILT, width=11)
    out = np.asarray(tile, dtype="f")
    if key in ("denim", "wool", "pleat"):
        yy, xx = np.mgrid[:h, :w]
        out += ((np.sin(xx * 1.33 + yy * 0.8) + np.sin(xx * 1.72 - yy * 0.74)) * 6)[
            :, :, None
        ]
    if key in ("loaf", "straw"):
        out += rng.normal(0, 10, (h, w, 1))
    return out


def atlas(output):
    base.atlas(output, layout=RECTS, artwork=graphic, finishes=FINISHES, seed=473)
