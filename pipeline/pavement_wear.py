"""Bake a seamless 16 m fracture mask for the road material. Requires Pillow."""
from math import cos, sin, pi
from pathlib import Path
from random import Random

from PIL import Image, ImageDraw

SIZE = 2048


def generate():
    rng = Random(412)
    surface = Image.new("L", (SIZE, SIZE))
    draw = ImageDraw.Draw(surface)

    def split(x, y, heading, length, width):
        direction = heading
        for step in range(length):
            direction += rng.uniform(-0.68, 0.68) + (heading - direction) * 0.27
            advance = rng.uniform(3, 13)
            dx, dy = advance * cos(direction), advance * sin(direction)
            weight = max(1, round(width * (1 - step / length) + rng.random()))
            shade = rng.randint(130, 255)
            # Wrap segments crossing the tile edges, including stroke width.
            for u in (x, x + SIZE if x < 20 else x - SIZE):
                for v in (y, y + SIZE if y < 20 else y - SIZE):
                    draw.line((u, v, u + dx, v + dy), fill=shade, width=weight)
            x, y = (x + dx) % SIZE, (y + dy) % SIZE
            if width > 2 and rng.random() < .05:
                split(x, y, direction + rng.choice([-1, 1]) * .85, rng.randint(6, 32), 1.6)

    for _ in range(43):
        split(rng.randrange(SIZE), rng.randrange(SIZE), rng.random() * 2 * pi,
              rng.randint(20, 95), rng.uniform(1.5, 4.0))
    return surface


if __name__ == "__main__":
    path = Path(__file__).resolve().parents[1] / "web/public/textures/fractures.png"
    generate().save(path, optimize=True)
