"""Verify packed geometry against #420 and print per-page resource budgets."""

import gzip
import json
import logging
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image
from population.budget import cost, texture_bytes
from v2.export import Input

from .build import BASE, HERE, OUT, PEOPLE

LOG = logging.getLogger(__name__)


def check_actor(src, packed, entry):
    assert packed.doc["nodes"] == src.doc["nodes"]
    a, b = src.doc["skins"][0], packed.doc["skins"][0]
    assert a["joints"] == b["joints"] and len(b["joints"]) == 80
    np.testing.assert_array_equal(
        src.read(a["inverseBindMatrices"]), packed.read(b["inverseBindMatrices"])
    )
    for old, new in zip(src.doc["animations"], packed.doc["animations"], strict=True):
        assert old["name"] == new["name"] and old["channels"] == new["channels"]
        for x, y in zip(old["samplers"], new["samplers"], strict=True):
            for k in ["input", "output"]:
                np.testing.assert_array_equal(src.read(x[k]), packed.read(y[k]))
    counts = np.zeros(3, dtype=int)
    assert len(packed.parts) == entry["parts"]
    for j, part in enumerate(packed.parts):
        original = [2] if j else range(min(len(src.parts), 2))
        for name in ["POSITION", "NORMAL", "JOINTS_0", "WEIGHTS_0"]:
            np.testing.assert_array_equal(
                packed.attribute(j, name),
                np.concatenate([src.attribute(i, name) for i in original]),
            )
        uv = packed.attribute(j, "TEXCOORD_0")
        assert np.isfinite(uv).all() and uv.min() >= 0 and uv.max() <= 1
        pos = packed.attribute(j, "POSITION")
        for lod, ref in enumerate([part["indices"], *part["extras"]["lod"]]):
            idx = packed.read(ref).ravel()
            assert len(idx) % 3 == 0 and len(idx) > 0 and idx.max() < len(uv)
            counts[lod] += len(idx) // 3
            if not j:
                assert abs(pos[idx, 1].min() - pos[:, 1].min()) < 0.006
                assert abs(pos[idx, 1].max() - pos[:, 1].max()) < 0.05
    assert counts[0] > counts[1] > counts[2] > 0
    assert counts.tolist() == entry["triangles"]
    return counts


def verify():
    pages = json.loads((HERE / "pages.json").read_text())
    seen = set()
    for page_id, page in enumerate(pages):
        tex = total = baseline = memory = materials = 0
        triangles = np.zeros(3, dtype=int)
        for im in page["images"]:
            path = OUT / im
            tex += texture_bytes(path)
            total += path.stat().st_size
            with Image.open(path) as image:
                image.load()
                assert image.format == "WEBP"
                if im.startswith("hair"):
                    assert image.getchannel("A").getextrema() == (0, 255)
        with TemporaryDirectory() as tmp:
            for p, entry in zip(PEOPLE, page["actors"], strict=True):
                assert entry["key"] == p["key"]
                seen.add((p["key"], entry["style"]))
                style = p["styles"][entry["style"]]
                original = Input(BASE / style["model"])
                _, parts, size, active, _ = cost(style)
                baseline += size
                memory += active
                materials += parts
                file = OUT / entry["file"]
                assert file.stat().st_size == entry["bytes"]
                total += entry["bytes"]
                dest = Path(tmp) / "model.glb"
                dest.write_bytes(gzip.decompress(file.read_bytes()))
                triangles += check_actor(original, Input(dest), entry)
        assert total < baseline and tex < memory
        LOG.info(
            "Page %s: %s triangles, %d -> %d bytes, %.2f -> %.2f MiB, %d -> 2 materials",
            page_id,
            triangles.tolist(),
            baseline,
            total,
            memory / 2**20,
            tex / 2**20,
            materials,
        )
    assert len(seen) == 32


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    verify()
