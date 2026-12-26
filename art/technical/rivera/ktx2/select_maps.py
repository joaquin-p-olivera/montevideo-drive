"""Transcode every candidate, measure fidelity, and retain worthwhile maps."""

import hashlib
import json
import logging
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

from .encode import DOCS, HERE, ROOT, profile, sources


def quality(source, rgba, *, normal=False):
    with Image.open(source) as image:
        ref = np.asarray(image.convert("RGBA"), dtype=np.float32)
    sample = np.fromfile(rgba, dtype="uint8").reshape(ref.shape).astype(np.float32)
    if normal or source.stem == "normal":

        def unit(x):
            vec = x[:, :, :3] / 127.5 - 1
            return vec / np.maximum(1e-6, np.linalg.norm(vec, axis=2, keepdims=True))

        angles = np.rad2deg(
            np.arccos(np.clip((unit(ref) * unit(sample)).sum(axis=2), -1, 1))
        )
        score = float(np.percentile(angles, 95))
        return {"degrees_p95": round(score, 3)}, score <= 7
    if source.stem == "surface":
        # glTF roughness and metalness only. R is unused.
        e = np.sqrt(
            np.mean(
                np.square(ref[:, :, 1:3] - sample[:, :, 1:3]), axis=(0, 1), dtype=float
            )
        )
        return {
            "roughness_rmse": round(float(e[0]), 3),
            "metal_rmse": round(float(e[1]), 3),
        }, max(e) <= 6
    visible = ref[:, :, 3] > 0
    rmse = float(np.sqrt(np.mean((ref[visible, :3] - sample[visible, :3]) ** 2)))
    alpha = int(np.max(np.abs(ref[:, :, 3] - sample[:, :, 3])))
    return {"rgb_rmse": round(rmse, 3), "alpha_max": alpha}, rmse <= 12 and alpha <= 4


def measure(folder, modules, scratch):
    paths = sources()
    files = [folder / p.relative_to(ROOT).with_suffix(".ktx2") for p in paths]
    shutil.copyfile(
        modules / "@babylonjs/ktx2decoder/wasm/msc_basis_transcoder.js",
        scratch / "msc.cjs",
    )
    subprocess.run(
        ["node", HERE / "decode.mjs", modules.resolve(), scratch, *files], check=True
    )
    rows = json.loads((scratch / "report.json").read_text())
    results = {}
    for i, (src, dest, row) in enumerate(zip(paths, files, rows, strict=True)):
        linear, alpha, codec = profile(src)
        assert row["srgb"] != linear and row["alpha"] == alpha, src
        with Image.open(src) as im:
            assert row["levels"] == max(im.size).bit_length()
        score, ok = quality(src, scratch / f"{i}.rgba")
        key = src.relative_to(ROOT)
        before, after = src.stat().st_size, dest.stat().st_size
        # Preserve coverage on cutouts until motion and distant mip tests on target.
        reason = (
            "alpha"
            if alpha
            else "quality"
            if not ok
            else "size"
            if after >= before
            else "selected"
        )
        if reason == "selected":
            out = HERE / "maps" / key.with_suffix(".ktx2")
            out.parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(dest, out)
        results[key.as_posix()] = {
            **row,
            **score,
            "codec": codec,
            "png": before,
            "ktx2": after,
            "decision": reason,
        }
    return results


def totals(rows):
    summary = {}
    for row in rows.values():
        use = row["decision"] == "selected"
        for field, value in [
            ("selected", int(use)),
            ("png", row["png"]),
            ("mixed", row["ktx2"] if use else row["png"]),
            ("rgba", row["rgba"]["bytes"]),
            ("bc7", row["desktop" if use else "rgba"]["bytes"]),
            ("astc_etc2", row["mobile" if use else "rgba"]["bytes"]),
        ]:
            summary[field] = summary.get(field, 0) + value
    return summary


def main():
    logging.basicConfig(level=logging.INFO)
    with tempfile.TemporaryDirectory() as tmp:
        rows = measure(Path(sys.argv[1]), Path(sys.argv[2]), Path(tmp))
    summary = totals(rows)
    logging.getLogger(__name__).info("%s", summary)
    (DOCS / "metrics.json").write_text(
        json.dumps({"summary": summary, "maps": rows}, indent=2) + "\n"
    )
    (HERE / "manifest.json").write_text(
        json.dumps(
            {
                key: hashlib.sha256((ROOT / key).read_bytes()).hexdigest()
                for key, r in rows.items()
                if r["decision"] == "selected"
            },
            indent=2,
        )
        + "\n"
    )


if __name__ == "__main__":
    main()
