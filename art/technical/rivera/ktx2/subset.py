"""Stage only requested GLBs with verified optional KTX2 maps and PNG fallback."""

import hashlib
import json
import shutil
import struct
import sys
from pathlib import Path

from .encode import HERE, ROOT
from .pack import upgrade


def subset(source, dest, models):
    source = source.resolve()
    if dest.resolve().is_relative_to(source) or dest.resolve().is_relative_to(ROOT):
        raise ValueError("Stage outside the source trees")
    dest.mkdir(parents=True, exist_ok=True)
    if any(dest.iterdir()):
        raise ValueError("Expected an empty directory")
    manifest = json.loads((HERE / "manifest.json").read_text())
    models = sorted(set(map(Path, models)))
    images = set()
    for key in models:
        path = source / key
        if (
            key.is_absolute()
            or ".." in key.parts
            or key.suffix != ".glb"
            or not path.resolve().is_relative_to(source)
        ):
            raise ValueError(key)
        data = path.read_bytes()
        size = struct.unpack_from("<I", data, 12)[0]
        doc = json.loads(data[20 : 20 + size])
        for image in doc.get("images", []):
            uri = image["uri"]
            img = key.parent / uri
            if (
                Path(uri).name != uri
                or img.suffix != ".png"
                or not (source / img).resolve().is_relative_to(source)
            ):
                raise ValueError(uri)
            images.add(img)
        out = dest / key
        out.parent.mkdir(exist_ok=True, parents=True)
        out.write_bytes(upgrade(data, key.parent, manifest))
    before = after = 0
    compressed = []
    for img in sorted(images):
        original = source / img
        before += original.stat().st_size
        shutil.copyfile(original, dest / img)
        if img.as_posix() in manifest:
            if (
                hashlib.sha256(original.read_bytes()).hexdigest()
                != manifest[img.as_posix()]
            ):
                raise ValueError(f"Stale map for {img}")
            img = img.with_suffix(".ktx2")
            compressed.append(img.as_posix())
            shutil.copyfile(HERE / "maps" / img, dest / img)
        after += (dest / img).stat().st_size
    return {
        "models": len(models),
        "images": len(images),
        "ktx2": compressed,
        "png_bytes": before,
        "mixed_bytes": after,
    }


if __name__ == "__main__":
    print(
        json.dumps(
            subset(Path(sys.argv[1]), Path(sys.argv[2]), json.load(sys.stdin)), indent=2
        )
    )
