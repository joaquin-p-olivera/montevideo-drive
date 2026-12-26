"""Rivera retail kit. Right-handed metres, street facing +Z."""

import argparse
import itertools
import json
import logging
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

LOGGER = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parent
SHOPS = [
    ("books", "La Orilla", "L I B R E R Í A"),
    ("coffee", "El Ceibo", "C A F É   •   B A R"),
]
# Base colour, perceptual roughness, metallic. The two last tiles are inscriptions.
PALETTE = {
    "lime": ("e7d7b8", 215, 0),
    "stone": ("756e63", 184, 0),
    "iron": ("292d2a", 105, 140),
    "brass": ("ecc382", 75, 190),
    "green": ("18554e", 148, 0),
    "red": ("9b3c29", 155, 0),
    "oak": ("ae7244", 149, 0),
    "shadow": ("392922", 230, 0),
    "glass": ("80a1ad", 46, 0),
    "cloth": ("ffe6b5", 218, 0),
    "blue": ("305672", 175, 0),
    "gold": ("ecad46", 165, 0),
}
RECTS = {k: (i % 4 * 256, 256 + i // 4 * 256, 256, 256) for i, k in enumerate(PALETTE)}
RECTS.update(books=(0, 0, 1024, 128), coffee=(0, 128, 1024, 128))


def atlas():
    rng = np.random.default_rng(360)
    color = Image.new("RGB", (1024, 1024))
    metal = color.copy()
    for key, (x, y, w, h) in RECTS.items():
        paint = {"books": "green", "coffee": "red"}.get(key, key)
        rgb, rough, m = PALETTE[paint]
        tile = Image.new("RGB", (w, h), "#" + rgb)
        if key in ("books", "coffee"):
            _, name, trade = next(s for s in SHOPS if s[0] == key)
            draw = ImageDraw.Draw(tile)
            for label, cx, font, size in [
                (name, 352, "Serif", 90),
                (trade, 765, "Sans", 31),
            ]:
                face = ImageFont.truetype(
                    f"/usr/share/fonts/truetype/dejavu/DejaVu{font}-Bold.ttf", size
                )
                draw.text((cx, 61), label, "#fff0c9", font=face, anchor="mm")
            for cx in (77, 947):
                draw.polygon(
                    [(cx, 41), (cx + 14, 64), (cx, 87), (cx - 14, 64)], "#ecbd72"
                )
            for line in (12, 115):
                draw.line((25, line, 999, line), "#ecbd72", 3)
        v, u = np.mgrid[:h, :w]
        grain = rng.normal(size=(h, w))

        def noise(a, b, w=w, h=h):
            return np.array(
                Image.fromarray(rng.standard_normal((b, a), dtype="f")).resize((w, h))
            )

        wear = grain * 2 + noise(12, 9) * 3
        if key in ("stone", "lime"):
            wear = (
                grain * 10 + noise(32, 24) * 6 - (v / h) ** 5 * (42 + noise(70, 3) * 18)
            )
            wear += np.where(grain > 1.65, 49, 0)
        if key == "oak":
            wear += noise(4, 105) * 15
        if key == "glass":
            wear = (
                45
                - 100 * v / h
                + noise(32, 3) * 6
                + np.where((u + 0.44 * v) % 205 < 40, 48, 0)
            )
        color.paste(
            Image.fromarray(
                np.clip(np.array(tile) + wear[:, :, None], 0, 255).astype("B")
            ),
            (x, y),
        )
        mr = np.zeros((h, w, 3), "B")
        mr[:, :, 1] = np.clip(rough - wear * 0.32, 0, 255)
        mr[:, :, 2] = m
        metal.paste(Image.fromarray(mr), (x, y))
    for name, img in [("paint", color), ("surface", metal)]:
        # Quantize the noisy channels to keep the shared download small.
        img.quantize(256, dither=Image.Dither.NONE).save(ROOT / f"{name}.png")


class Kit:
    normal_scale = None
    rects = RECTS
    output = ROOT

    def __init__(self):
        self.parts = [[], []]

    def face(self, key, points, u_span=(0, 1)):
        x, y, w, h = self.rects[key]
        a, b, c, d = (
            (x + 7) / 1024,
            (y + 7) / 1024,
            (x + w - 7) / 1024,
            (y + h - 7) / 1024,
        )
        a, c = (a + (c - a) * u for u in u_span)
        p = np.array(points)
        n = np.cross(p[1] - p[0], p[2] - p[0])
        n = n / np.linalg.norm(n)
        self.parts[key == "glass"].extend(
            [
                (*pos, *n, *uv)
                for pos, uv in zip(points, [(a, d), (c, d), (c, b), (a, b)])
            ]
        )

    def block(self, key, l, r, b, t, back, z, front=False):
        self.face(key, [(l, b, z), (r, b, z), (r, t, z), (l, t, z)])
        if front:
            return
        self.face(key, [(r, b, back), (l, b, back), (l, t, back), (r, t, back)])
        for x, s, e in [(l, back, z), (r, z, back)]:
            self.face(key, [(x, b, s), (x, b, e), (x, t, e), (x, t, s)])
        for y, s, e in [(t, z, back), (b, back, z)]:
            self.face(key, [(l, y, s), (r, y, s), (r, y, e), (l, y, e)])

    def lathe(self, key, x, y, z, profile, sides=12):
        # Revolve a radius/height profile around Y, from the bottom up.
        for i in range(sides):

            def point(j, pair):
                angle = math.tau * j / sides
                radius, height = pair
                return (
                    x + radius * math.sin(angle),
                    y + height,
                    z + radius * math.cos(angle),
                )

            for low, high in itertools.pairwise(profile):
                self.face(
                    key,
                    [
                        point(i, low),
                        point(i + 1, low),
                        point(i + 1, high),
                        point(i, high),
                    ],
                )

    def occlusion(self, a):
        # Approximate ambient occlusion inside the reveals and near the paving.
        y, z = a[:, 1], a[:, 2]
        ao = np.interp(z, [-1, -0.5, -0.22, 0], [0.22, 0.61, 0.74, 1])
        ao *= np.interp(y, [0, 0.45, 2.1, 2.73, 2.9], [0.62, 1, 1, 0.61, 1])
        tread = (np.abs(y - 0.045) < 1e-6) & (a[:, 4] > 0.99)
        ao[tread] = np.interp(
            np.abs(a[tread, 0] - self.door), [0, 0.31, 0.54], [1, 0.68, 0.29]
        )
        return ao

    def save(self, name):
        data = bytearray()
        views, accessors, primitives = [], [], []

        def put(arr, kind):
            offset = len(data)
            data.extend(arr.tobytes())
            views.append({"buffer": 0, "byteOffset": offset, "byteLength": arr.nbytes})
            entry = {
                "bufferView": len(views) - 1,
                "componentType": 5123 if kind == "SCALAR" else 5126,
                "count": len(arr),
                "type": kind,
            }
            if kind == "VEC3":
                entry.update(min=arr.min(0).tolist(), max=arr.max(0).tolist())
            accessors.append(entry)
            return len(accessors) - 1

        for i, part in enumerate(self.parts):
            if not part:
                continue
            a = np.array(part, dtype="<f4")
            assert len(a) < 65536 and np.isfinite(a).all()
            idx = (np.arange(0, len(a), 4)[:, None] + [0, 1, 2, 0, 2, 3]).astype("<u2")
            attrs = {
                "POSITION": put(a[:, :3], "VEC3"),
                "NORMAL": put(a[:, 3:6], "VEC3"),
                "TEXCOORD_0": put(a[:, 6:], "VEC2"),
            }
            if i == 0:
                ao = self.occlusion(a)
                attrs["COLOR_0"] = put(
                    np.repeat(ao[:, None], 3, axis=1).astype("<f4"), "VEC3"
                )
            primitives.append(
                {
                    "attributes": attrs,
                    "indices": put(idx.flatten(), "SCALAR"),
                    "material": i,
                }
            )
        pbr = {
            "baseColorTexture": {"index": 0},
            "metallicRoughnessTexture": {"index": 1},
        }
        doc = {
            "asset": {"version": "2.0", "generator": "Rivera kit"},
            "scene": 0,
            "scenes": [{"nodes": [0]}],
            "nodes": [{"mesh": 0, "name": name}],
            "meshes": [{"primitives": primitives}],
            "buffers": [{"byteLength": len(data)}],
            "bufferViews": views,
            "accessors": accessors,
            "images": [{"uri": f"{s}.png"} for s in ("paint", "surface")],
            "textures": [{"source": i} for i in range(2)],
            "materials": [
                {"name": "Shell", "pbrMetallicRoughness": pbr},
                {
                    "name": "Pane",
                    "alphaMode": "BLEND",
                    "pbrMetallicRoughness": dict(
                        **pbr, baseColorFactor=[1, 1, 1, 0.32]
                    ),
                },
            ],
        }
        if self.normal_scale is not None:
            doc["images"].append({"uri": "normal.png"})
            doc["textures"].append({"source": 2})
            doc["materials"][0]["normalTexture"] = {
                "index": 2,
                "scale": self.normal_scale,
            }
        if not self.parts[1]:
            doc["materials"].pop()
        header = json.dumps(doc, separators=(",", ":")).encode()
        header += b" " * (-len(header) % 4)
        blob = (
            struct.pack(
                "<4sIII4s",
                b"glTF",
                2,
                28 + len(header) + len(data),
                len(header),
                b"JSON",
            )
            + header
            + struct.pack("<I4s", len(data), b"BIN\0")
            + data
        )
        (self.output / f"{name}.glb").write_bytes(blob)
        LOGGER.info(
            "%s: %d triangles, %d bytes",
            name,
            sum(map(len, self.parts)) // 2,
            len(blob),
        )


def build_shell(shop, lod, width, *, furnished=True):
    kit = Kit()
    box = kit.block
    near, far = lod == 0, lod == 2
    books = shop == "books"
    paint = "green" if books else "red"
    half = width / 2
    left, right = 0.21 - half, half - 0.21
    door = right - 0.62 if books else left + 0.62
    kit.door = door
    l, r = (left, right - 1.24) if books else (left + 1.24, right)
    # Continuous soffit, masonry returns and recessed entrance.
    box("lime", -half, half, 2.76, 3.6, -1, 0)
    for x in (-half, right):
        box("lime", x, x + 0.21, 0.38, 2.76, -1, 0)
        box("stone", x, x + 0.21, 0, 0.38, -1, 0.012)
    if furnished:
        box("shadow", left, right, 0, 2.76, -1, -0.98, True)
    # Extra vertices for the worn path through the centre of the sill.
    for a, b in itertools.pairwise((-0.62, -0.31, 0, 0.31, 0.62)):
        box("stone", door + a, door + b, 0, 0.045, -0.61, 0.01)
    box("oak", door - 0.62, door + 0.62, 0.045, 2.76, -0.64, -0.60, True)
    box("shadow", door - 0.49, door + 0.49, 0.24, 2.68, -0.59, -0.57, True)
    for x in (door - 0.58, door + 0.58):
        box(paint, x - 0.04, x + 0.04, 0.045, 2.76, -0.65, -0.09)
    for y, h in [(0.045, 0.19), (2.2, 0.095), (2.67, 0.09)]:
        box(paint, door - 0.54, door + 0.54, y, y + h, -0.56, -0.49)
    box("glass", door - 0.54, door + 0.54, 0.23, 2.68, 0, -0.53, True)
    if not far:
        for x in (door - 0.51, door + 0.51):
            box("brass", x - 0.018, x + 0.018, 0.23, 2.68, -0.54, -0.49)
        x = door + (0.37 if books else -0.37)
        box("brass", x - 0.018, x + 0.018, 0.82, 1.36, -0.46, -0.421)
        for y in (0.85, 1.31):
            box("iron", x - 0.015, x + 0.015, y, y + 0.03, -0.54, -0.45)
        for y in (1.48, 1.52):
            box("cloth", door - 0.49, door + 0.49, y, y + 0.012, 0, -0.517, True)
    box("stone", l, r, 0, 0.44, -1, -0.04)
    box("iron", l, r, 0.44, 0.51, -0.45, 0.018)
    box("glass", l, r, 0.51, 2.75, 0, -0.175, True)
    panes = 3 if books else 2
    for x in np.linspace(l + 0.035, r - 0.035, panes + 1):
        box(paint, x - 0.035, x + 0.035, 0.51, 2.76, -0.26, -0.06)
        if near:
            box("brass", x - 0.008, x + 0.008, 0.51, 2.76, -0.061, -0.048)
    for y in (0.51, 2.21, 2.69):
        box(paint, l, r, y, y + 0.065, -0.23, -0.072)
    if near:
        for x in np.linspace(l, r, 7)[1:-1]:
            box("iron", x - 0.006, x + 0.006, 0, 0.44, 0, -0.038, True)
    if not furnished:
        return kit
    if near:
        for y in np.arange(2.31, 2.68, 0.065):
            box("oak", l, r, y, y + 0.033, -0.38, -0.315)

    # Two clusters leave a service gap at the mullion, even at minimum width.
    def cup_center(index, total):
        split = total // 2
        start, end, group_index, size = (
            (0.07, 0.39, index, split)
            if index < split
            else (0.61, 0.93, index - split, total - split)
        )
        return l + (r - l) * (start + (end - start) * group_index / (size - 1))

    def handle(center, depth, direction, inner, outer, bottom, top):
        x0, x1 = sorted((center + direction * inner, center + direction * outer))
        box("cloth", x0, x1, bottom, top, depth - 0.01, depth + 0.01)

    # Display case behind the glass. Keep the ledges at distance.
    rng = np.random.default_rng(360)
    for row in range(3 if books else 2):
        y = 0.62 + row * (0.41 if books else 0.65)
        box("oak", l, r, y - 0.06, y, -0.96, -0.36, far)
        count = (36 if books else 8) if near else (10 if not far else 5)
        step = (r - l - 0.24) / count
        for i in range(count):
            x = l + 0.12 + step * i
            h = rng.uniform(0.19, 0.36)
            key = ["red", "gold", "blue", "cloth", "green", "oak"][rng.integers(6)]
            if not books and near:
                center = x + step / 2
                if row:
                    kit.lathe(
                        "green" if i % 3 else "red",
                        center,
                        y,
                        -0.6,
                        [(0.065, 0), (0.065, 0.23), (0.026, 0.28), (0.026, 0.37)],
                        10,
                    )
                    kit.lathe(
                        "cloth", center, y, -0.6, [(0.067, 0.06), (0.067, 0.18)], 10
                    )
                    kit.lathe(
                        "brass",
                        center,
                        y,
                        -0.6,
                        [(0.029, 0.35), (0.029, 0.38), (0.001, 0.38)],
                        10,
                    )
                else:
                    center = cup_center(i, count)
                    depth = (-0.55, -0.66, -0.61, -0.54, -0.65, -0.56, -0.67, -0.59)[i]
                    direction = (-1, 1, 1, -1, 1, -1, -1, 1)[i]
                    kit.lathe(
                        "cloth",
                        center,
                        y,
                        depth,
                        [
                            (0.095, 0),
                            (0.13, 0.02),
                            (0.058, 0.026),
                            (0.088, 0.15),
                            (0.077, 0.15),
                        ],
                        12,
                    )
                    kit.lathe(
                        "shadow", center, y, depth, [(0.077, 0.147), (0.001, 0.147)]
                    )
                    for dy in (0.06, 0.117):
                        handle(
                            center,
                            depth,
                            direction,
                            0.07,
                            0.124,
                            y + dy,
                            y + dy + 0.014,
                        )
                    handle(center, depth, direction, 0.111, 0.125, y + 0.06, y + 0.13)
                continue
            if not books:
                key, h = ("green", 0.32) if row else ("cloth", 0.15)
                x += 0.24 * step
                display_width = step * 0.56
                if not row:
                    display_width = min(display_width, 0.24)
                    x = cup_center(i, count) - display_width * 0.455
            else:
                display_width = step
            box(key, x, x + display_width * 0.91, y, y + h, -0.8, -0.45, far)
            if near:
                box(
                    "cloth",
                    x + 0.01,
                    x + step * 0.91 - 0.01,
                    y + h * 0.65,
                    y + h * 0.76 if books else y + h * 0.96,
                    0,
                    -0.448,
                    True,
                )
    if not books and not far:
        for x in np.linspace(l + 0.5, r - 0.5, 3):
            box("iron", x - 0.008, x + 0.008, 1.98, 2.76, -0.63, -0.61)
            if near:
                kit.lathe(
                    "brass",
                    x,
                    1.86,
                    -0.62,
                    [
                        (0.165, 0),
                        (0.14, 0.07),
                        (0.095, 0.12),
                        (0.035, 0.14),
                        (0.035, 0.19),
                    ],
                )
                kit.lathe("cloth", x, 1.86, -0.62, [(0.001, 0), (0.164, 0)])
            else:
                box("gold", x - 0.13, x + 0.13, 1.87, 2, -0.73, -0.49)
    return kit


def build(shop, lod, width, *, furnished=True):
    kit = build_shell(shop, lod, width, furnished=furnished)
    box = kit.block
    books = shop == "books"
    near, far = lod == 0, lod == 2
    paint = "green" if books else "red"
    half = width / 2
    left, right = 0.21 - half, half - 0.21
    box(shop, left, right, 2.91, 3.49, 0, 0.075, True)
    box(paint, left - 0.02, right + 0.02, 2.89, 3.51, -0.02, 0.07)
    box("stone", -half, half, 3.52, 3.6, -0.04, 0.108)
    # Sloped fabric, curved scallops and a folded drip edge.
    reach = 0.42 if books else 0.86
    n = 1 if books else 19
    for i in range(n):
        a, b = left + (right - left) * i / n, left + (right - left) * (i + 1) / n
        key = paint if i % 2 == 0 else "cloth"
        sheet = [(a, 2.64, reach), (b, 2.64, reach), (b, 2.88, 0.02), (a, 2.88, 0.02)]
        kit.face(key, sheet)
        kit.face(key, sheet[::-1])
        segments = 6 if near and not books else 1
        for j in range(segments):

            def hem(k, a=a, b=b, segments=segments):
                return (
                    a + (b - a) * k / segments,
                    2.51 - 0.055 * math.sin(math.pi * k / segments),
                    reach,
                )

            p, q = hem(j), hem(j + 1)
            kit.face(key, [p, q, (q[0], 2.64, reach), (p[0], 2.64, reach)])
    if not far:
        box("brass", left, right, 2.635, 2.655, reach - 0.025, reach + 0.008)
        for x in (left + 0.07, right - 0.07):
            box("iron", x - 0.018, x + 0.018, 2.595, 2.635, -0.08, reach - 0.02)
    prefix = "" if furnished else "open-"
    kit.save(f"{prefix}{shop}-{lod}")


def main():
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser()
    parser.add_argument("--width", type=float, default=5.4)
    width = parser.parse_args().width
    if not 4.2 <= width <= 6.4:
        parser.error("Width outside 4.2–6.4 m")
    atlas()
    for shop, *_ in SHOPS:
        for lod in range(3):
            build(shop, lod, width)
            if shop == "coffee":
                build(shop, lod, width, furnished=False)


if __name__ == "__main__":
    main()
