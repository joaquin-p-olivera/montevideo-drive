"""Pressed reflectors with ribbed lenses in the free margin of the livery atlas."""

import numpy as np
from PIL import Image

WIDTH, HEIGHT = 512, 208
FOOT = 1776
LEFT = {"Lights": 908, "Tail": 1480}
WHITE = (964 / 2048, 1460 / 2048)


def install(atlas):
    v, u = np.mgrid[0:HEIGHT, 0:WIDTH]
    u = u / (WIDTH - 1)
    v = v / (HEIGHT - 1)

    def shine(x, w):
        return np.exp(-np.square(x / w))

    def layer(luma, tint):
        return luma[:, :, None] * np.array(tint)

    def paste(name, pixels):
        image = Image.fromarray(np.clip(pixels, 0, 255).astype("uint8"))
        atlas.paste(image, (LEFT[name], FOOT))

    # Facets in the high and low beam bowls. The horizon is inverted in
    # each concave cup. Fine flutes catch a narrow highlight along the base.
    base = 26 + 28 * u + 154 * shine(v - 0.07, 0.046) + 72 * shine(v - 0.866, 0.038)
    for center, width in [(0.182, 0.161), (0.544, 0.187)]:
        x = (u - center) / width
        y = (v - 0.46) / 0.422
        radius = (np.abs(x) ** 3.1 + np.abs(y) ** 3.1) ** (1 / 3.1)
        angle = np.arctan2(y, x)
        band = np.cos(8 * angle + 2 * radius) + 0.18 * np.cos(32 * x)
        folded = radius + 0.022 * band + 0.053 * x
        cup = (
            58
            + 22 * band
            + 95 * shine(folded - 0.746, 0.156)
            + 84 * shine(y - 0.36, 0.23)
        )
        cup += 40 * shine(folded - 0.94, 0.032) - 94 * shine(folded - 0.865, 0.044)
        cup += (
            79 * shine(y + 0.42, 0.14)
            - 122 * shine(y + 0.19, 0.159)
            - 86 * shine(x - 0.26, 0.126)
        )
        socket = np.hypot(x, y * 0.83)
        cup = np.where(
            socket < 0.255,
            38 + 84 * shine(socket - 0.202, 0.035) + 123 * shine(y - 0.053, 0.092),
            cup,
        )
        base = np.where(radius <= 1, cup, base)
    base += shine(v - 0.91, 0.076) * (88 + 36 * np.sin(246 * u))
    head = layer(base, (0.92, 0.97, 1.0))
    turn = layer(
        97 + 37 * np.cos(215 * u) + 100 * shine(v - 0.65, 0.16), (1, 0.59, 0.15)
    )
    head = np.where(
        ((u > 0.78) & (u < 0.869) & (v > 0.22) & (v < 0.789))[:, :, None], turn, head
    )
    head += layer(
        74 * shine(v - 0.136 + 0.051 * u, 0.017) + 16 * shine(v - 0.26, 0.19), (1, 1, 1)
    )
    head += layer(
        shine(u - 0.903, 0.074) * (56 + 29 * np.cos(244 * u)), (0.93, 0.97, 1)
    )
    head *= (1 - 0.72 * shine(v - 0.04, 0.09) - 0.58 * shine(v - 0.97, 0.099))[
        :, :, None
    ]
    paste("Lights", head)
    # Red lens over a recessed frame, clear reversing cell and prism array.
    ribs = 13 * np.cos(239 * u) + 9 * np.cos(98 * v)
    light = 88 + ribs + 53 * shine(v - 0.31, 0.21) + 22 * u
    light += 88 * shine(v - 0.215, 0.067) + 63 * shine(v - 0.836, 0.052)
    for x in [0.55, 0.71, 0.87]:
        light += 108 * shine(u - x - 0.053 * (0.5 - v), 0.052) * shine(v - 0.514, 0.245)
    red = layer(light, (1, 0.105, 0.145))
    clear = layer(96 + 2 * ribs + 97 * shine(v - 0.64, 0.043), (0.97, 0.96, 0.87))
    red = np.where(((u < 0.417) & (v > 0.472) & (v < 0.762))[:, :, None], clear, red)
    red += layer(
        83 * shine(v - 0.099, 0.028) + 24 * shine(v - 0.175, 0.116), (1, 0.84, 0.82)
    )
    paste("Tail", red)


def coordinates(name, uv):
    return [
        (
            (LEFT[name] + 4 + u * (WIDTH - 8)) / 2048,
            (FOOT + 4 + (1 - v) * (HEIGHT - 8)) / 2048,
        )
        for u, v in uv
    ]
