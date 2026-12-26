"""Adapt the apartment atlas to exposed brick, rain channels and canvas."""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from ..apartments.materials import field, material

TEXTURES = Path(__file__).resolve().parents[4] / "web/public/textures"


def scan(name, channel, n):
    with Image.open(TEXTURES / f"{name}_{channel}_1k.jpg") as source:
        return np.asarray(source.resize((n, n), Image.Resampling.LANCZOS), float)


def sample(key, rng):
    color, surface, normal = material(key, rng)
    y, x = np.indices((512, 512))
    if key == "brick":
        source = np.tile(scan("brick_wall_02", "diff", 330), (2, 2, 1))[:512, :512]
        # Keep the fired red palette while preserving chipped mortar edges.
        value = source.mean(axis=2)
        mortar = np.clip((value - 140) / 66, 0, 1)
        color = (
            source * [0.82, 0.56, 0.46]
            + [22, 10, 9]
            + mortar[:, :, None] * [-58, -1, 15]
        )
        color -= np.maximum(field(rng, 56, 3), 0)[:, :, None] * 9
        normal = np.tile(scan("brick_wall_02", "nor", 165), (2, 2, 1))[:256, :256]
        surface[:, :, 1] = np.clip(202 + 0.34 * (value[::2, ::2] - 120), 120, 245)
    elif key in ("white", "cement", "stone"):
        grain = scan("clay_plaster", "diff", 512).mean(axis=2)
        run = np.maximum(0, field(rng, 85, 2) + 0.3 * field(rng, 280, 8))
        dirt = run * np.exp(-y / (20 + run * 35))
        color += (grain - grain.mean())[:, :, None] * 0.72
        color -= dirt[:, :, None] * [32, 31, 27]
        if key == "stone":
            color *= [0.54, 0.61, 0.64]
        if key == "white":
            color *= [0.96, 0.89, 0.79]
        normal = normal * 0.52 + scan("clay_plaster", "nor", 256) * 0.48
    elif key == "lime":
        # The brick profile has no lime walls. Reserve their slot for lettering.
        plate = Image.new("RGB", (512, 512), "#183839")
        draw = ImageDraw.Draw(plate)
        draw.rectangle((20, 24, 491, 487), outline="#ba9155", width=6)
        font = ImageFont.truetype("DejaVuSerif.ttf", 67)
        line = Image.new("L", (512, 105))
        ImageDraw.Draw(line).text(
            (256, 52), "Jacarandá", font=font, anchor="mm", fill=255
        )
        plate.paste("#f1cb87", (0, 55, 512, 455), line.resize((512, 400)))
        color = np.asarray(plate) + field(rng, 200, 200)[:, :, None] * 6
        surface[:] = [0, 103, 68]
        normal[:] = [128, 128, 255]
    elif key == "screen":
        stripe = (x // 32) % 2
        color = np.where(stripe[:, :, None], [43, 82, 76], [209, 191, 153])
        color = (
            color
            * (1 + 0.06 * field(rng, 512, 512) + 0.05 * field(rng, 8, 4))[:, :, None]
        )
        surface[:] = [0, 210, 0]
        normal[:] = [128, 128, 255]
    elif key == "garage":
        color *= [0.56, 0.79, 0.85]
    elif key == "lobby":
        color += np.exp(-((x - 256) ** 2 / 49000 + (y - 116) ** 2 / 31000))[
            :, :, None
        ] * [104, 66, 27]
    return color, surface, normal
