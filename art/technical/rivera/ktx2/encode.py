"""Build deterministic Basis Universal candidates without touching the PNG masters."""

import logging
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DOCS = ROOT.parents[2] / "docs/art/technical/rivera/ktx2"
LOG = logging.getLogger(__name__)


def sources():
    # Only images referenced by the current GLBs. wear/masks is an authoring aid.
    return sorted(
        p
        for p in [*ROOT.glob("*.png"), *ROOT.glob("*/*.png")]
        if p.name != "masks.png" and p.parent != HERE
    )


def profile(path):
    with Image.open(path) as image:
        alpha = image.convert("RGBA").getextrema()[3][0] != 255
    linear = path.stem in ("surface", "normal")
    return linear, alpha, "UASTC" if linear or alpha else "ETC1S"


def encode(path, folder):
    linear, alpha, codec = profile(path)
    target = folder / path.relative_to(ROOT).with_suffix(".ktx2")
    compress(path, target, linear, alpha, codec, normal=path.stem == "normal")


def compress(path, target, linear, alpha, codec, *, normal=False, tile=False, q=200):
    target.parent.mkdir(exist_ok=True, parents=True)
    args = [
        os.getenv("BASISU", "basisu"),
        "-ktx2",
        "-mipmap",
    ]
    if not tile:
        args.append("-mip_clamp")
    args.append("-no_multithreading")
    args += ["-linear", "-mip_linear"] if linear else ["-mip_srgb"]
    if normal:
        args += ["-normal_map", "-mip_renorm"]
    if codec == "UASTC":
        args += [
            "-uastc",
            "-uastc_level",
            "1",
            "-uastc_rdo_l",
            "0.6" if alpha else "1.5",
            "-uastc_rdo_m",
            "-ktx2_zstandard_level",
            "12",
        ]
    else:
        args += ["-q", str(q), "-comp_level", "1"]
    with tempfile.TemporaryDirectory() as tmp:
        # Expand indexed and tRNS sources explicitly for the v1.15 PNG reader.
        source = Path(tmp) / "source.png"
        with Image.open(path) as image:
            image.convert("RGBA" if alpha else "RGB").save(source, compress_level=1)
        result = subprocess.run(
            [*args, "-output_file", str(target), str(source)],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            check=False,
        )
        if result.returncode:
            raise RuntimeError(result.stdout.decode(errors="replace")[-1200:])
    LOG.info(
        "%s %s %s -> %s",
        path,
        codec,
        path.stat().st_size,
        target.stat().st_size,
    )


def main():
    logging.basicConfig(level=logging.INFO)
    folder = Path(sys.argv[1])
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(lambda p: encode(p, folder), sources()))


if __name__ == "__main__":
    main()
