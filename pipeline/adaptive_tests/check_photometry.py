"""Manual white balance sensitivity check on five reviewed Ciudad Vieja thumbnails."""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

from regional_adaptive_photometry import LUMA, photos, white_balance
from regional_facade_ai_local import REFERENCE, load_photo
from regional_world import digest, read, require


def legacy(image):
    pixels = image[::8, ::8].reshape(-1, 3)
    mean = pixels[photos.clean(pixels)].mean(axis=0)
    return np.clip(mean.mean()/np.maximum(mean, 1), .8, 1.2)


def normalize(rgb):
    return rgb/(rgb @ LUMA)


def panel(row, directory):
    if directory is None:
        return np.asarray(load_photo(row)[0])
    path = directory/row["file"]
    require(digest(path.read_bytes()) in (row["sha256"], row.get("alternateSha256")),
            "Unexpected thumbnail encoding")
    with Image.open(path) as photo:
        return np.asarray(photo.convert("RGB"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, help="Local thumbnails by manifest filename, otherwise use Commons")
    args = parser.parse_args()
    rows = read(REFERENCE)
    errors = {"legacy": [], "adaptive": []}
    for row in rows:
        image = panel(row, args.photos)
        for name, estimate in (("legacy", legacy), ("adaptive", lambda x: white_balance(x)[0])):
            base = normalize(estimate(image))
            for cast in ([1.06, 1., .95], [.96, 1., 1.04]):
                for exposure in (.85, 1.15):
                    gain = np.array(cast)*exposure
                    changed = np.clip(np.rint(image*gain), 0, 255).astype(np.uint8)
                    restored = normalize(gain*estimate(changed))
                    errors[name].append(np.max(np.abs(restored-base)))
    for name, values in errors.items():
        print(f"{name} n={len(values)} median={np.median(values):.5f} max={max(values):.5f}")


if __name__ == "__main__":
    main()
