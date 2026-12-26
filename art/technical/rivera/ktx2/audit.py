"""Trial encodes of opaque scans outside the GLB library. No runtime edits."""

import json
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .encode import HERE, ROOT, compress
from .select_maps import quality

PUBLIC = ROOT.parents[2] / "web/public"
TEXTURES = PUBLIC / "textures"


def candidates():
    for path in sorted(TEXTURES.rglob("*_diff_*.jpg")):
        yield path, "color"
    for path in sorted(TEXTURES.glob("*_nor_1k.jpg")):
        yield path, "normal"
    yield TEXTURES / "waternormals.jpg", "normal"
    yield TEXTURES / "rivera/minerals.jpg", "linear"
    yield PUBLIC / "models/buceo/rivera/frontages-light.png", "linear"


def trial(job):
    path, role, folder, q = job
    target = folder / path.relative_to(PUBLIC).with_suffix(".ktx2")
    compress(
        path,
        target,
        role != "color",
        False,
        "ETC1S" if role == "color" else "UASTC",
        normal=role == "normal",
        q=q,
        tile=path.name != "frontages-light.png",
    )
    return target


def measure(folder, modules, items):
    files = [
        folder / path.relative_to(PUBLIC).with_suffix(".ktx2") for path, _ in items
    ]
    result = {}
    with tempfile.TemporaryDirectory() as tmp:
        scratch = Path(tmp)
        shutil.copyfile(
            modules / "@babylonjs/ktx2decoder/wasm/msc_basis_transcoder.js",
            scratch / "msc.cjs",
        )
        subprocess.run(
            ["node", HERE / "decode.mjs", modules.resolve(), scratch, *files],
            check=True,
        )
        rows = json.loads((scratch / "report.json").read_text())
        for i, ((path, role), target, row) in enumerate(
            zip(items, files, rows, strict=True)
        ):
            assert row["srgb"] == (role == "color") and not row["alpha"], path
            score, _ = quality(path, scratch / f"{i}.rgba", normal=role == "normal")
            result[path.relative_to(PUBLIC).as_posix()] = {
                "role": role,
                "original": path.stat().st_size,
                "ktx2": target.stat().st_size,
                **score,
                **row,
            }
    return result


if __name__ == "__main__":
    output = Path(sys.argv[1])
    items = list(candidates())
    q = 200
    if sys.argv[3:] == ["--fine"]:
        items = [
            (p, r)
            for p, r in items
            if p.name in {"leafy_grass_diff_1k.jpg", "brick_wall_02_diff_2k.jpg"}
        ]
        q = 255
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(trial, [(p, r, output, q) for p, r in items]))
    print(json.dumps(measure(output, Path(sys.argv[2]), items), indent=2))
