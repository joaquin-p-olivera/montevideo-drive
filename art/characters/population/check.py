"""Offline validation of the committed population and the outfit manifest."""

import io
import json
import logging
from pathlib import Path

import numpy as np
from PIL import Image
from v2.export import Input

HERE = Path(__file__).resolve().parent


def validate():
    catalog = json.loads((HERE / "people.json").read_text())
    assert len({p["key"] for p in catalog}) == len(catalog) == 8
    rigs = {}
    outfits = set()
    for p in catalog:
        assert len(p["styles"]) == 4
        assert 1.5 <= p["height"] <= 2
        for s in p["styles"]:
            file = HERE / s["model"]
            model = Input(file)
            doc = model.doc
            assert s["bytes"] == file.stat().st_size
            skin = doc["skins"][0]
            bones = tuple(doc["nodes"][i]["name"] for i in skin["joints"])
            family = p["key"][0]
            assert len(set(bones)) == 80
            assert set(bones) == rigs.setdefault(family, set(bones))
            assert model.read(skin["inverseBindMatrices"]).shape == (80, 16)
            assert {a["name"] for a in doc["animations"]} == {
                "walk",
                "wait",
                "left",
                "right",
            }
            for a in doc["animations"]:
                for sampler in a["samplers"]:
                    times = model.read(sampler["input"]).flatten()
                    assert np.all(np.diff(times) > 0)
                    values = model.read(sampler["output"])
                    assert len(values) == len(times) and np.isfinite(values).all()
            assert len(doc["images"]) == s["maps"]
            assert len(model.parts) == s["materials"]
            triangles = 0
            for j, part in enumerate(model.parts):
                pos = model.attribute(j, "POSITION")
                idx = model.read(part["indices"])
                assert idx.max() < len(pos) and len(idx) % 3 == 0
                triangles += len(idx) // 3
                assert np.isfinite(pos).all()
                assert model.attribute(j, "JOINTS_0").max() < 80
                np.testing.assert_allclose(
                    model.attribute(j, "WEIGHTS_0").sum(1), 1, atol=1e-5
                )
            assert triangles == s["triangles"]
            if "texture" in s:
                path = HERE / s["texture"]
                assert path.stat().st_size == s["extra"]
                tex = doc["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"][
                    "index"
                ]
                image = doc["images"][doc["textures"][tex]["source"]]
                with (
                    Image.open(io.BytesIO(model.view(image["bufferView"]))) as base,
                    Image.open(path) as alt,
                ):
                    assert alt.size == base.size
                    alt.verify()
            outfits.add((s["model"], s.get("texture")))
    assert len(outfits) == 32
    logging.getLogger(__name__).info(
        "Validated eight rigs and %d combinations", len(outfits)
    )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    validate()
