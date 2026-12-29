"""Pack only the rows referenced by the walk inserts. Sources are MIT TA assets."""

from pathlib import Path

from PIL import Image

root = Path(__file__).resolve().parents[1]
target = root.parents[2] / "web/public/textures/rivera/walk-kit.webp"


def build():
    plain = Image.open(root / "sidewalks/paint.png").convert("RGB")
    wear = Image.open(root / "wear/paint.png").convert("RGB")
    atlas = Image.new("RGB", (1024, 1024))
    # First four whole tiles, their bevels and the three selected wear regions.
    atlas.paste(plain.crop((0, 0, 1024, 256)))
    atlas.paste(plain.crop((0, 512, 1024, 768)), (0, 256))
    atlas.paste(wear.crop((0, 512, 1024, 1024)), (0, 512))
    # Cool the replacement concrete to the dry grey of the adjacent #549 walk.
    atlas = Image.merge(
        "RGB",
        tuple(
            band.point(lambda x, gain=k: x * gain)
            for band, k in zip(atlas.split(), (0.695, 0.731, 0.775))
        ),
    )
    atlas.save(target, quality=89, method=6)


if __name__ == "__main__":
    build()
