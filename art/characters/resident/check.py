"""Check each outfit against the rig, facial controls and clips in resident.glb."""

import logging

import numpy as np

from resident.tailor import HERE, SOURCE, STYLES
from v2.export import Input


def check(base, style):
    model = Input(HERE / f"{style}.glb")
    doc = model.doc
    assert len(doc["skins"][0]["joints"]) == 80
    for key in ["skins", "nodes", "animations", "materials", "textures", "images"]:
        assert doc[key] == base.doc[key], (style, key)
    assert {a["name"] for a in doc["animations"]} == {"wait", "walk", "left", "right"}
    # The index layout is pinned to this body. Only its streams and albedo may differ.
    body = model.parts[0]
    mutable = {
        doc["accessors"][idx]["bufferView"]
        for idx in [*body["attributes"].values(), body["indices"]]
    }
    albedo = doc["images"][1]["bufferView"]
    assert len(doc["bufferViews"]) == len(base.doc["bufferViews"])
    for i, v in enumerate(doc["bufferViews"]):
        assert v["byteOffset"] % 4 == 0 and len(model.view(i)) == v["byteLength"]
        if i not in mutable and i != albedo:
            assert model.view(i) == base.view(i), (style, i)
    assert len(model.parts) == 3
    p = model.attribute(0, "POSITION")
    original = base.attribute(0, "POSITION")
    # Unchanged shoes, hands and sleeves outside the fitted panels.
    unchanged = (original[:, 1] < 0.70) | (abs(original[:, 0]) > 0.21)
    np.testing.assert_array_equal(p[: len(original)][unchanged], original[unchanged])
    for name in ("JOINTS_0", "WEIGHTS_0", "TEXCOORD_0", "NORMAL"):
        stream = model.attribute(0, name)
        assert len(stream) == len(p) and np.isfinite(stream).all()
        np.testing.assert_array_equal(stream[: len(original)], base.attribute(0, name))
    assert model.attribute(0, "JOINTS_0").max() < 80
    np.testing.assert_allclose(model.attribute(0, "WEIGHTS_0").sum(1), 1, atol=1e-5)
    uv = model.attribute(0, "TEXCOORD_0")
    assert uv.min() >= 0 and uv.max() <= 1
    indices = model.read(body["indices"])
    assert indices.max() < len(p)
    triangles = sum(len(model.read(part["indices"])) for part in model.parts) // 3
    assert triangles <= 12000
    logging.getLogger(__name__).info(
        "%s: %d triangles, skin and motion preserved", style, triangles
    )
    return model.view(albedo), p[855:1663, 1].min()


def main():
    logging.basicConfig(level=logging.INFO)
    base = Input(SOURCE)
    colors, hems = zip(*(check(base, s) for s in STYLES), strict=True)
    assert len(set(colors)) == len(set(hems)) == 4


if __name__ == "__main__":
    main()
