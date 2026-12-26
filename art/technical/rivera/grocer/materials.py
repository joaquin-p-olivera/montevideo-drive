"""Paint a worn enamel shop, food packaging and reusable PBR swatches."""

from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
SCANS = ROOT.parents[3] / "web/public/textures"
# Logical 1K layout shared by the 2K albedo and 1K data maps.
RECTS = {"market": (0, 0, 1024, 112)}
for i, name in enumerate(("groceries", "pasta", "tea", "drinks")):
    RECTS[name] = (i % 2 * 512, 112 + i // 2 * 96, 512, 96)
BASE = {
    "cream": "b5a17d",
    "jade": "245245",
    "dark": "352d24",
    "iron": "322e29",
    "oak": "8c5a33",
    "honey": "c89354",
    "glass": "465550",
    "tile": "ab997a",
    "awning": "1a5144",
    "linen": "dac69b",
    "plinth": "34413d",
    "steel": "9c9383",
    "board": "212b25",
    "mate": "af3921",
    "coffee": "6e2d1c",
    "panel": "28554b",
}
for i, name in enumerate(BASE):
    RECTS[name] = (i % 4 * 256, 304 + i // 4 * 128, 256, 128)
SMALL = {
    "red": "b73621",
    "gold": "e19322",
    "leaf": "687833",
    "blue": "21527b",
    "light": "fff3c6",
    "white": "f2e1bd",
    "wine": "771f16",
    "mint": "80a077",
    "open": "782a20",
    "cold": "8d271d",
    "tomato": "f5e6bc",
    "orange": "edd59d",
    "apple": "fff0c8",
    "hours": "f2e3c7",
    "bag": "ba9e74",
    "seal": "c4a65f",
}
for i, name in enumerate(SMALL):
    RECTS[name] = (i % 8 * 128, 816 + i // 8 * 104, 128, 104)
IVORY = "#ffedbf"
GILT = "#dda856"


@lru_cache(None)
def font(size, face="SansCondensed-Bold"):
    return ImageFont.truetype(
        "/usr/share/fonts/truetype/dejavu/DejaVu" + face + ".ttf", size
    )


def label(d, x, y, text, size, color=IVORY, face="SansCondensed-Bold"):
    d.text((x, y), text, anchor="mm", font=font(size, face), fill=color)


def fascia(d):
    for pad in (21, 29):
        d.rectangle(
            (pad, pad, 2047 - pad, 223 - pad), outline=GILT, width=4 if pad == 21 else 2
        )
    for x in (53, 1994):
        for y in (51, 172):
            d.ellipse(
                (x - 7, y - 7, x + 7, y + 7), fill="#513833", outline=IVORY, width=2
            )
    for x in (439, 1584):
        d.line((x, 47, x, 176), fill=GILT, width=4)
    label(d, 260, 91, "ALMACÉN", 58)
    label(d, 260, 151, "D E   B A R R I O", 26, GILT)
    label(d, 1019, 118, "LA ESQUINA", 145, "#101f18", "SerifCondensed-Bold")
    label(d, 1014, 111, "LA ESQUINA", 145, IVORY, "SerifCondensed-Bold")
    label(d, 1790, 84, "FRUTAS  Y", 49)
    label(d, 1790, 144, "VERDURAS", 49, GILT)


def stock(d, key, rng):
    shades = [
        "#913c27",
        "#254f45",
        "#c08b32",
        "#f1d594",
        "#32506b",
        "#aa3223",
        "#b08f60",
    ]
    x = 18
    while x < 964:
        w = int(rng.integers(43, 83))
        h = int(rng.integers(103, 151))
        tone = rng.choice(shades)
        name = rng.choice(["SUR", "Sol", "TÉ", "ARROZ", "RÍO", "Molino", "YERBA"])
        for _ in range(int(rng.integers(1, 5))):
            if x + w > 1010:
                return
            top = 177 - h
            if key == "drinks":
                d.rounded_rectangle(
                    (x + w * 0.35, top, x + w * 0.65, top + 47), 6, "#64633c"
                )
                d.rounded_rectangle((x + 1, top + 34, x + w - 3, 176), 13, "#52462e")
                d.rectangle((x + w * 0.31, top, x + w * 0.69, top + 10), fill=GILT)
            else:
                d.rounded_rectangle((x, top, x + w - 3, 178), 6, tone)
                d.rectangle((x + 4, top + 4, x + w - 7, top + 9), fill=IVORY)
            d.rectangle(
                (x + 1, 91, x + w - 4, 148), fill=tone if key == "drinks" else IVORY
            )
            label(
                d,
                x + w / 2,
                111,
                name,
                min(21, int((w - 5) / len(name) * 1.45)),
                IVORY if key == "drinks" else "#412319",
            )
            d.ellipse((x + w / 2 - 10, 128, x + w / 2 + 10, 144), fill=GILT)
            d.line((x + 6, top + 9, x + 6, 166), fill="#e3cc91", width=2)
            x += w + int(rng.integers(0, 6))


def graphic(key, w, h, rng):
    tile = Image.new("RGB", (w, h), "#" + BASE.get(key, SMALL.get(key, "1b342e")))
    d = ImageDraw.Draw(tile)
    if key == "market":
        fascia(d)
    elif key in ("groceries", "pasta", "tea", "drinks"):
        d.rectangle((0, 0, w, h), fill="#211c19")
        stock(d, key, rng)
    elif key in ("board", "mate", "coffee"):
        d.rectangle((20, 20, 491, 235), outline=GILT, width=4)
        if key == "board":
            label(d, 256, 59, "HOY   •   OFERTAS", 43, GILT)
            label(d, 256, 124, "Tomate     $ 89", 44, IVORY, "Serif-Italic")
            label(d, 256, 188, "Naranja    $ 65", 44, IVORY, "Serif-Italic")
        elif key == "mate":
            for i in range(10):
                d.line((110, 142, 38 + i * 17, 36), fill="#d55a27", width=6)
            d.line((112, 117, 157, 42), fill=IVORY, width=8)
            d.ellipse((51, 95, 170, 206), fill="#45261b", outline=IVORY, width=5)
            d.ellipse((57, 91, 165, 124), fill="#999449", outline=IVORY, width=5)
            label(d, 334, 75, "YERBA MATE", 34)
            label(d, 333, 139, "Orilla", 70, IVORY, "Serif-BoldItalic")
            label(d, 333, 193, "S U A V E", 24, GILT)
        else:
            label(d, 256, 85, "CAFÉ  •  MOLIDO", 41, GILT)
            label(d, 256, 159, "DEL PUERTO", 55)
    elif key in ("open", "cold", "hours", "tomato", "orange", "apple", "bag", "seal"):
        lines = {
            "open": ("ABIERTO", "P A S E"),
            "hours": ("LUN A SÁB", "8 a 21 h"),
            "cold": ("BEBIDAS", "F R Í A S"),
            "tomato": ("TOMATE", "$89"),
            "orange": ("NARANJA", "$65"),
            "apple": ("MANZANA", "$98"),
            "bag": ("ARROZ", "SUR"),
            "seal": ("COSECHA", "LOCAL"),
        }[key]
        color = IVORY if key in ("open", "cold") else "#3f2418"
        d.rectangle((19, 21, 236, 186), outline=color, width=4)
        label(d, 128, 69, lines[0], 35, color)
        label(
            d,
            128,
            134,
            lines[1],
            61 if key in ("tomato", "orange", "apple") else 33,
            color,
            "Serif-BoldItalic",
        )
    elif key in ("plinth", "tile", "panel"):
        for x in range(0, w, 60 if key == "panel" else 98):
            d.line((x, 0, x, h), fill="#211c19", width=5)
            d.line((x + 4, 0, x + 4, h), fill="#96896f", width=2)
        if key != "panel":
            for y in range(0, h, 80):
                d.line((0, y, w, y), fill="#534a3a", width=4)
    return np.asarray(tile, dtype="f")


def material(key, w, h, rng, scan, color):
    u, v = np.meshgrid(np.linspace(0, 1, w), np.linspace(0, 1, h))
    edge = np.minimum.reduce([u, v, 1 - u, 1 - v])

    def grain(nx, ny):
        return np.asarray(
            Image.fromarray(rng.standard_normal((ny, nx)).astype("f")).resize(
                (w, h), Image.Resampling.BICUBIC
            )
        )

    big = grain(13, 9)
    mid = grain(w // 6, h // 6)
    grit = grain(w, h)
    streak = grain(w // 4, 4)
    height = mid * 0.012
    rough = 180 + mid * 4 + big * 7
    metal = np.zeros((h, w))
    weather = big * 4 + mid * 4 + grit * 4
    if key in ("cream", "plinth", "tile", "dark"):
        photo = np.asarray(scan.resize((w, h)), dtype="f")
        weather += (photo - photo.mean()) * 0.85 + big * 9 + streak * 6
        weather -= np.clip((v - 0.72) * 3 + mid * 0.18 + big * 0.19, 0, 1) * 58
        height += photo * 0.032 + mid * 0.22
        if key != "cream":
            height += color[:, :, 0] * 0.013
    elif key in ("oak", "honey", "bag"):
        fibre = grain(5, h) + grain(8, h // 3) + np.sin(v * 144 + grain(4, 6) * 2)
        weather += fibre * 9 + big * 6 - 28 * np.exp(-edge * 17)
        height += fibre * 0.22
    elif key in ("jade", "steel", "iron", "market", "panel"):
        worn = (mid + 0.55 * big + 0.55 * grit + 1.6 * np.exp(-edge * 24)) > 2.24
        weather += streak * 7 + big * 5 - 28 * np.exp(-edge * 18)
        color[worn] = [159, 124, 87]
        rough = 126 + big * 15 + mid * 15 + 58 * worn
        metal[:] = 172 if key in ("steel", "iron") else 22
        height += mid * 0.13 - worn * 0.55
    elif key in ("awning", "linen"):
        weather += np.sin(30 * u) * 10 + streak * 5 - 25 * v + grit * 5
        height += np.sin(30 * u) * 0.5
    elif key == "glass":
        dust = np.maximum(0, 1 - edge * 8 + big * 0.18)
        weather = grit * 3 + streak * 2 + dust * 48 + np.sin((u + 0.4 * v) * 13) * 5
        rough = 34 + np.abs(streak) * 11 + 98 * dust
    elif key in ("red", "gold", "leaf"):
        weather = big * 5 + mid * 2 - 22 * v
        rough -= 38
    return color + weather[:, :, None], height, rough, metal


def atlas(output, *, layout=RECTS, artwork=graphic, finishes=None, seed=47199):
    rng = np.random.default_rng(seed)
    finishes = finishes or {}
    paint = Image.new("RGB", (2048, 2048))
    surface = Image.new("RGB", (512, 512))
    normal = Image.new("RGB", (1024, 1024), (128, 128, 255))
    with Image.open(SCANS / "concrete_pavement_diff_1k.jpg") as im:
        scan = im.convert("L")

    def image(arr):
        return Image.fromarray(np.clip(arr, 0, 255).astype("uint8"))

    for key, (x, y, w, h) in layout.items():
        base = artwork(key, 2 * w, 2 * h, rng)
        color, height, rough, metal = material(
            finishes.get(key, key), 2 * w, 2 * h, rng, scan, base
        )
        paint.paste(image(color), (2 * x, 2 * y))
        data = np.stack((metal * 0, rough, metal), axis=-1)
        surface.paste(image(data).resize((w // 2, h // 2)), (x // 2, y // 2))
        dy, dx = np.gradient(
            np.asarray(Image.fromarray(height.astype("f")).resize((w, h)))
        )
        n = np.stack((-dx, -dy, np.ones_like(dx)), axis=-1)
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        normal.paste(image(127.5 * (n + 1)), (x, y))
    for key, im in (("paint", paint), ("surface", surface), ("normal", normal)):
        im.save(output / (key + ".png"), compress_level=6)
