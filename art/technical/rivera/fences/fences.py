"""Street boundaries in metres. Local +Z faces the sidewalk."""

import json
import logging
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from art.technical.rivera.finishes.relief import refine
from art.technical.rivera.generate import Kit

ROOT = Path(__file__).resolve().parent
TYPES = ("render", "brick", "wire", "post", "mail1", "mail2", "mail3", "wicket")
RECTS = {
    "render": (0, 0, 512, 256),
    "brick": (512, 0, 512, 256),
    "wire": (0, 256, 512, 256),
    "bars": (512, 256, 512, 256),
}
COLORS = {
    "stone": "a39b8c",
    "iron": "324440",
    "rust": "805037",
    "blue": "324d69",
    "cap": "cfc5b0",
    "steel": "758483",
    "brass": "c89552",
    "slot": "191d20",
    "mail1": "173554",
    "mail2": "173554",
    "mail3": "173554",
    "base": "857c70",
    "chalk": "ece7d1",
    "green": "365d50",
    "dark": "3b3736",
    "red": "a35038",
}
RECTS.update(
    {k: (i % 4 * 256, 512 + i // 4 * 128, 256, 128) for i, k in enumerate(COLORS)}
)


def atlas(output):
    rng = np.random.default_rng(430)
    paint = Image.new("RGBA", (1024, 1024))
    surface = Image.new("RGB", paint.size)
    for key, (x, y, w, h) in RECTS.items():
        metal = key in ("bars", "wire", "iron", "steel", "brass", "green", "dark")
        tile = Image.new(
            "RGB",
            (w, h),
            "#"
            + COLORS.get(
                key,
                {"wire": "849590", "bars": "34413f", "brick": "c2b39f"}.get(
                    key, "d6c5a8"
                ),
            ),
        )
        pen = ImageDraw.Draw(tile)
        if key == "brick":
            for row in range(7):
                for col in range(-1, 10):
                    a = 7 + (col + 0.5 * (row % 2)) * 49.8
                    b = 7 + row * 34.57
                    v = int(rng.integers(-23, 21))
                    pen.rectangle(
                        (a + 1, b + 2, a + 48, b + 33), fill=(165 + v, 87 + v, 58 + v)
                    )
                    pen.line(
                        (a + 1, b + 1, a + 48, b + 1),
                        fill=(99 + v, 60 + v, 43 + v),
                        width=2,
                    )
        if key.startswith("mail"):
            pen.rounded_rectangle((10, 9, 245, 118), 9, outline="#f7edd8", width=4)
            for i, digit in enumerate(("2746", "2748", "2750")[int(key[-1]) - 1]):
                for seg in {
                    "0": "abcdef",
                    "2": "abged",
                    "4": "fgbc",
                    "5": "afgcd",
                    "6": "afgecd",
                    "7": "abc",
                    "8": "abcdefg",
                }[digit]:
                    k = "abcdefg".index(seg)
                    a, b, c, d = [
                        (0, 0, 31, 0),
                        (31, 0, 31, 35),
                        (31, 35, 31, 70),
                        (0, 70, 31, 70),
                        (0, 35, 0, 70),
                        (0, 0, 0, 35),
                        (0, 35, 31, 35),
                    ][k]
                    left = 33 + i * 53
                    pen.line(
                        (left + a, 28 + b, left + c, 28 + d), fill="#fff6da", width=8
                    )
        if key in ("iron", "green", "dark", "steel"):
            for _ in range(67):
                a, b = rng.integers(0, [w, h])
                pen.ellipse((a, b, a + int(rng.integers(1, 9)), b + 2), fill="#865134")
        noise = rng.normal(0, 5 if metal else 10, (h, w))
        for scale, gain in [(8, 5), (32, 7)]:
            noise += np.asarray(
                Image.fromarray(
                    rng.normal(0, gain, (h // scale, w // scale)).astype("f")
                ).resize((w, h), Image.Resampling.BICUBIC)
            )
        if key in ("render", "brick", "base", "stone"):
            depth = np.asarray(
                Image.fromarray(rng.uniform(0.5, 1.6, (1, 30)).astype("f")).resize(
                    (w, 1)
                )
            )
            noise -= np.linspace(0, 1, h)[:, None] ** 4 * depth * 52
        rgb = np.asarray(tile, dtype=float) + np.round(noise[:, :, None] / 6) * 6
        rgba = Image.fromarray(np.clip(rgb, 0, 255).astype("uint8")).convert("RGBA")
        if key in ("wire", "bars"):
            yy, xx = np.mgrid[:h, :w]
            if key == "wire":
                u, v = (xx - 7) * 24 / 498, (yy - 7) * 13 / 242
                mask = (
                    np.minimum(
                        abs((u + v + 0.5) % 1 - 0.5), abs((u - v + 0.5) % 1 - 0.5)
                    )
                    < 0.072
                )
            else:
                mask = abs(((xx - 7) * 18 / 498) % 1 - 0.5) < 0.135
            rgba.putalpha(Image.fromarray(mask.astype("uint8") * 255))
        paint.paste(rgba, (x, y))
        orm = np.zeros((h, w, 3), dtype="uint8")
        orm[:, :, 1] = np.clip(
            (116 if metal else 211) + np.round(noise / 14) * 8, 60, 245
        )
        orm[:, :, 2] = 160 if metal else 0
        surface.paste(Image.fromarray(orm), (x, y))
    refine(output, "fences", Fence.rects, paint, surface)
    paint.quantize(
        256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE
    ).save(output / "paint.png")
    surface.convert("P", palette=Image.Palette.ADAPTIVE).save(output / "surface.png")


class Fence(Kit):
    normal_scale = 0.72
    rects = RECTS

    def face(self, key, points, u_span=(0, 1)):
        if key == "brick":
            width = math.dist(points[0], points[1])
            u_span = (0, min(1, width / 2.4))
        super().face(key, points, u_span)

    def __init__(self, kind, lod):
        super().__init__()
        self.kind, self.lod = kind, lod
        if kind in ("render", "brick", "wire"):
            self.span()
        elif kind == "wicket":
            self.wicket()
        else:
            self.post()

    def occlusion(self, a):
        return 0.71 + 0.29 * np.minimum(1, a[:, 1] * 2)

    def wall(self, key, l, r, b, t, depth):
        self.block(key, l, r, b, t, -depth, depth)

    def rod(self, key, x, b, t, w, z=0):
        r = w / 2
        if not self.lod:
            self.block(key, x - r, x + r, b, t, z - r, z + r)
        else:
            for a, c in ((-r, r), (r, -r)):
                self.face(
                    key,
                    [
                        (x + a, b, z + c),
                        (x + c, b, z + c),
                        (x + c, t, z + c),
                        (x + a, t, z + c),
                    ],
                )
                self.face(
                    key,
                    [
                        (x + c, b, z + c),
                        (x + c, b, z + a),
                        (x + c, t, z + a),
                        (x + c, t, z + c),
                    ],
                )

    def ring(self, x, y, r):
        for i in range(12):

            def p(j, s):
                a = math.pi * j / 6
                return (x + s * math.cos(a), y + s * math.sin(a), 0.025)

            self.face(
                "dark", [p(i, r), p(i + 1, r), p(i + 1, r - 0.015), p(i, r - 0.015)]
            )

    def span(self):
        brick = self.kind == "brick"
        wire = self.kind == "wire"
        key = "steel" if wire else "dark" if brick else "iron"
        h = 0.19 if wire else 0.68 if brick else 0.51
        if self.lod < 2:
            self.wall("base", -1.2, 1.2, 0, 0.105, 0.116)
        self.wall(
            "stone" if wire else self.kind,
            -1.2,
            1.2,
            0.105 if self.lod < 2 else 0,
            h,
            0.098,
        )
        self.wall("cap", -1.2, 1.2, h, h + 0.067, 0.126)
        if not self.lod:
            self.wall("stone", -1.2, 1.2, h - 0.027, h, 0.113)
        b = h + 0.10
        t = 1.63 if wire else 1.54
        for y in [b, t]:
            self.wall(key, -1.2, 1.2, y - 0.023, y + 0.023, 0.032)
        if wire:
            for x in [-1.18, 0, 1.18]:
                self.rod("steel", x, b, t, 0.039)
            if not self.lod:
                self.wall("steel", -1.2, 1.2, 0.32, 0.337, 0.022)
        if wire or self.lod == 2:
            self.block(
                "wire" if wire else "bars", -1.18, 1.18, b, t, -0.01, 0, front=True
            )
            return
        if brick:
            self.wall(key, -1.2, 1.2, t - 0.197, t - 0.17, 0.021)
        for i in range(18):
            x = (i - 8.5) * 2.4 / 18
            self.rod(key, x, b + 0.023, t - 0.023 if not self.lod else t + 0.115, 0.029)
            if not self.lod:
                if brick and i < 17:
                    self.ring(x + 1.2 / 18, t - 0.096, 0.064)
                self.rod(key, x, t + 0.023, t + 0.115, 0.029)
                if brick:
                    self.block(
                        "brass",
                        x - 0.022,
                        x + 0.022,
                        t + 0.09,
                        t + 0.119,
                        -0.022,
                        0.022,
                    )
                elif i % 3 == 1:
                    self.block(
                        "green", x - 0.03, x + 0.03, b + 0.11, b + 0.167, -0.03, 0.03
                    )

    def post(self):
        self.wall("stone", -0.15, 0.15, 0, 1.75, 0.15)
        self.wall("cap", -0.15, 0.15, 1.75, 1.83, 0.18)
        if self.lod < 2:
            self.wall("base", -0.15, 0.15, 0, 0.24, 0.161)
            self.wall("base", -0.15, 0.15, 1.698, 1.75, 0.165)
        if not self.lod:
            self.wall("chalk", -0.143, 0.143, 1.83, 1.854, 0.145)
        if self.kind == "post":
            return
        self.block("blue", -0.132, 0.132, 1.398, 1.54, 0.15, 0.166)
        self.block(self.kind, -0.129, 0.129, 1.4, 1.538, 0.166, 0.167, True)
        self.block("green", -0.135, 0.135, 0.94, 1.17, 0.15, 0.183)
        if self.lod < 2:
            self.block("slot", -0.112, 0.112, 1.093, 1.132, 0.183, 0.187)
            self.block("iron", -0.128, 0.128, 1.132, 1.153, 0.183, 0.213)
            self.block("steel", -0.047, 0.047, 1.22, 1.34, 0.15, 0.172)
            self.block("brass", -0.019, 0.019, 1.245, 1.282, 0.172, 0.183)
        if not self.lod:
            self.block("chalk", -0.058, 0.058, 1.003, 1.046, 0.183, 0.185)
            for x in [-0.11, 0.11]:
                self.block("steel", x - 0.005, x + 0.005, 0.959, 0.97, 0.183, 0.187)

    def wicket(self):
        for x in [-0.558, 0.558]:
            self.rod("iron", x, 0.055, 1.666, 0.058)
        for y in [0.083, 0.442, 1.535]:
            self.wall("iron", -0.529, 0.529, y - 0.028, y + 0.028, 0.031)
        self.wall("green", -0.529, 0.529, 0.111, 0.414, 0.017)
        if self.lod == 2:
            self.face(
                "bars",
                [
                    (-0.529, 0.47, 0),
                    (0.529, 0.47, 0),
                    (0.529, 1.507, 0),
                    (-0.529, 1.507, 0),
                ],
                (0, 0.5),
            )
        else:
            for i in range(9):
                self.rod("iron", (i - 4) * 0.117, 0.47, 1.507, 0.028)
            self.block("iron", 0.374, 0.53, 0.877, 1.095, -0.027, 0.027)
            self.block("brass", 0.322, 0.49, 1.009, 1.035, 0.054, 0.08)
            self.block("brass", 0.46, 0.49, 1.009, 1.035, 0.027, 0.054)
        if not self.lod:
            for i in range(8):
                x = (i - 3.5) * 0.128
                self.block("iron", x - 0.006, x + 0.006, 0.111, 0.414, 0.017, 0.025)
            for y in [0.24, 1.38]:
                self.block("steel", -0.6, -0.561, y, y + 0.103, -0.04, 0.04)
            self.block("slot", 0.461, 0.48, 0.922, 0.961, 0.027, 0.03)

    def export(self, output):
        name = f"{self.kind}-{self.lod}"
        self.output = output
        self.save(name)
        if (
            self.kind == "wire"
            or self.kind == "brick"
            and self.lod == 0
            or self.lod == 2
            and self.kind in ("render", "brick", "wicket")
        ):
            path = output / f"{name}.glb"
            blob = path.read_bytes()
            size = struct.unpack_from("<I", blob, 12)[0]
            doc = json.loads(blob[20 : 20 + size])
            doc["materials"][0].update(
                name="Screen", doubleSided=True, alphaMode="MASK", alphaCutoff=0.24
            )
            header = json.dumps(doc, separators=(",", ":")).encode()
            header += b" " * (-len(header) % 4)
            tail = blob[20 + size :]
            path.write_bytes(
                struct.pack(
                    "<4sIII4s",
                    b"glTF",
                    2,
                    20 + len(header) + len(tail),
                    len(header),
                    b"JSON",
                )
                + header
                + tail
            )


def generate(output=ROOT):
    output.mkdir(parents=True, exist_ok=True)
    atlas(output)
    for kind in TYPES:
        for lod in range(3):
            Fence(kind, lod).export(output)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    generate()
