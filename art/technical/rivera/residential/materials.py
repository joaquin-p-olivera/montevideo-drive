"""Two complementary finishes share a single residential atlas."""

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from ..apartments.materials import field, material
from ..brick.materials import sample as brick_sample
from ..brick.materials import scan


def trim(rng):
    # Neither shell uses exposed brick. Reuse its cell for two nameplates
    # and two fabrics, leaving a gutter around each UV island.
    plate = Image.new("RGB", (512, 512))
    draw = ImageDraw.Draw(plate)
    for top, background, ink, name, font in (
        (0, "#213f39", "#edcc8b", "Las Acacias", "DejaVuSerif.ttf"),
        (128, "#493325", "#ffebc0", "B R I S A S", "DejaVuSans.ttf"),
    ):
        draw.rectangle((0, top, 511, top + 127), fill=background)
        draw.rectangle((21, top + 19, 490, top + 108), outline=ink, width=3)
        draw.text(
            (256, top + 63),
            name,
            font=ImageFont.truetype(font, 66),
            anchor="mm",
            fill=ink,
        )
    x = np.arange(512)
    fabric = np.asarray(plate, dtype=float).copy()
    fabric[256:384] = np.where((x % 64 < 35)[:, None], [138, 61, 38], [223, 199, 152])
    fabric[384:] = np.where((x % 64 < 5)[:, None], [189, 178, 152], [42, 85, 85])
    fabric += (field(rng, 512, 512) * 7 + field(rng, 17, 9) * 4)[:, :, None]
    surface = np.full((256, 256, 3), [0, 207, 0], float)
    surface[:128] = [0, 114, 76]
    return fabric, surface, np.full_like(surface, [128, 128, 255])


def sample(key, rng):
    if key == "brick":
        return trim(rng)
    if key in ("stone", "white", "cement", "garage", "lobby"):
        color, surface, normal = brick_sample(key, rng)
        if key == "white":
            color *= [1.01, 1.07, 1.16]
        return color, surface, normal
    color, surface, normal = material(key, rng)
    if key == "lime":
        grain = scan("clay_plaster", "diff", 512).mean(axis=2)
        chips = np.clip(
            0.06 * (grain.mean() - grain) + field(rng, 31, 22) * 0.6 - 1.5, 0, 1
        )
        color *= [0.94, 0.82, 0.69]
        color += (grain - grain.mean() - chips * 42)[:, :, None]
        normal = 0.4 * normal + 0.6 * scan("clay_plaster", "nor", 256)
        surface[:, :, 1] += chips[::2, ::2] * 20
    elif key == "screen":
        y, x = np.indices((512, 512))
        # A smoked parapet with a brushed channel and panel joints.
        joint = (x % 118) < 5
        color *= [0.58, 0.87, 0.9]
        color += np.clip(1 - y / 455, 0, 1)[:, :, None] ** 2 * [27, 39, 45]
        color[y > 449] = [43, 47, 46]
        color[joint] = [35, 39, 40]
        color[(x % 118 == 5) | (y == 449)] = [139, 142, 134]
        surface[:, :, 1] = 72
    elif key == "wood":
        color *= [1.13, 1.16, 1.08]
    elif key == "tile":
        color *= [0.98, 1.28, 0.86]
    return color, surface, normal
