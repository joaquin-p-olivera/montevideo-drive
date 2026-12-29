"""TA sidewalk tiles and damage masks. All source maps are from the MIT kits."""

from pathlib import Path

from PIL import Image

root = Path(__file__).resolve().parents[1]
target = root.parents[2] / "web/public/textures/rivera/walk-kit.webp"


def build():
    tiles = Image.open(root / "sidewalks/paint.png").convert("RGB")
    masks = Image.open(root / "wear/masks.png").convert("RGB")
    paint = Image.open(root / "wear/paint.png").convert("RGB")
    atlas = Image.new("RGB", (1024, 512))
    atlas.paste(tiles.crop((0, 0, 1024, 256)))
    # A single lookup returns the split, the mortar footprint and aggregate.
    split = masks.crop((0, 768, 512, 1024)).getchannel("G")
    repair = masks.crop((512, 768, 1024, 1024)).getchannel("B")
    mortar = paint.crop((512, 768, 1024, 1024)).getchannel("G")
    atlas.paste(Image.merge("RGB", (split, repair, mortar)), (0, 256))
    atlas.save(target, quality=95, method=6)


if __name__ == "__main__":
    build()
