"""Verify the skin, animation curves and cost against the checked-in Buceo sources."""

import logging

import numpy as np

from export import HERE, SOURCE, Input


def check(style):
    base = Input(SOURCE)
    actor = Input(HERE / f"{style}.glb")
    previous = Input(HERE.parent / f"{style}-0.glb")
    assert len(actor.parts) == 1
    assert len(actor.doc["images"]) == 3
    assert len(actor.doc["materials"]) == 1
    skin = actor.doc["skins"][0]
    assert len(skin["joints"]) == 80
    assert skin["joints"] == base.doc["skins"][0]["joints"]
    assert actor.doc["nodes"] == base.doc["nodes"]
    np.testing.assert_array_equal(
        actor.read(skin["inverseBindMatrices"]),
        base.read(base.doc["skins"][0]["inverseBindMatrices"]),
    )
    for attr in ("POSITION", "NORMAL", "JOINTS_0", "WEIGHTS_0"):
        original = np.concatenate([base.attribute(i, attr) for i in range(2)])
        np.testing.assert_array_equal(
            actor.attribute(0, attr)[: len(original)], original
        )
    weights = actor.attribute(0, "WEIGHTS_0")
    np.testing.assert_allclose(weights.sum(1), 1, atol=1e-5)
    assert actor.attribute(0, "JOINTS_0").max() < 80
    np.testing.assert_array_equal(
        actor.attribute(0, "TEXCOORD_0"), previous.attribute(0, "TEXCOORD_0")
    )
    triangles = actor.read(actor.parts[0]["indices"])
    np.testing.assert_array_equal(
        triangles, previous.read(previous.parts[0]["indices"])
    )
    assert triangles.max() < len(weights) and len(triangles) <= 36000
    assert {clip["name"] for clip in actor.doc["animations"]} == {
        "walk",
        "wait",
        "left",
        "right",
    }
    for clip, source in zip(
        actor.doc["animations"], base.doc["animations"], strict=True
    ):
        assert clip["name"] == source["name"] and clip["channels"] == source["channels"]
        for curve, ref in zip(clip["samplers"], source["samplers"], strict=True):
            for key in ["input", "output"]:
                np.testing.assert_array_equal(
                    actor.read(curve[key]), base.read(ref[key])
                )
    logging.getLogger(__name__).info(
        "%s: source joint order, weights, UVs and all four clips OK", style
    )


def main():
    logging.basicConfig(level=logging.INFO)
    for style in ["jacket", "scarf"]:
        check(style)


if __name__ == "__main__":
    main()
