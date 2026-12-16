"""Make a temporary lightweight Mapillary review copy, retaining source links."""
from pathlib import Path
from shutil import copyfile
import sys

from PIL import Image


def preview(root, target):
    for source in root.glob("*/*"):
        dest = target/source.relative_to(root)
        dest.parent.mkdir(parents=True, exist_ok=True)
        if source.suffix == ".jpg":
            with Image.open(source) as image:
                image.thumbnail((1024, 768))
                image.convert("RGB").save(dest, quality=84)
        elif source.name in {"index.html", "metadata.json"}:
            copyfile(source, dest)


if __name__ == "__main__":
    preview(Path(sys.argv[1]), Path(sys.argv[2]))
