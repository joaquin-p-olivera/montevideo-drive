"""Measure sole drift in the exported clips, including between baked keys."""

import json
import logging
import struct
from pathlib import Path

import numpy as np


def check(path):
    raw = path.read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20 : 20 + size])

    def data(index):
        a = doc["accessors"][index]
        v = doc["bufferViews"][a["bufferView"]]
        return np.frombuffer(
            raw,
            {5126: "f", 5121: "B"}[a["componentType"]],
            offset=28 + size + v["byteOffset"],
            count=v["byteLength"] // (4 if a["componentType"] == 5126 else 1),
        ).reshape(a["count"], -1)

    lod = int(path.stem[-1])
    primitives = doc["meshes"][0]["primitives"]
    assert len(primitives) == 1 and len(doc["materials"]) == 1
    assert len(doc["images"]) == (3 if lod == 0 else 1)
    assert (
        doc["accessors"][primitives[0]["indices"]]["count"]
        <= 3 * [12000, 4000, 1000][lod]
    )
    attrs = doc["meshes"][0]["primitives"][0]["attributes"]
    uv = data(attrs["TEXCOORD_0"])
    assert np.all((uv >= 0) & (uv <= 1))
    np.testing.assert_allclose(
        np.linalg.norm(data(attrs["NORMAL"]), axis=1), 1, atol=1e-5
    )
    weights = data(attrs["WEIGHTS_0"])
    np.testing.assert_allclose(weights.sum(1), 1, atol=1e-6)
    points = data(attrs["POSITION"])
    joints = data(attrs["JOINTS_0"])
    tracks = {}
    for animation in doc["animations"]:
        channels = {}
        for channel in animation["channels"]:
            sampler = animation["samplers"][channel["sampler"]]
            target = channel["target"]
            channels[target["node"], target["path"]] = data(sampler["output"])
        tracks[animation["name"]] = channels
        duration = data(sampler["input"])[-1, 0]
        assert (
            duration
            == {"start": 0.5, "walk": 1, "wait": 3, "idle": 4}[animation["name"]]
        )
    idle_offset = (
        tracks["idle"][0, "translation"][0, 1] - doc["nodes"][0]["translation"][1]
    )
    np.testing.assert_allclose(points[:, 1].max() + idle_offset, 1.76, atol=0.0002)
    for key in tracks["walk"]:
        for name in ["walk", "idle", "wait"]:
            np.testing.assert_allclose(
                tracks[name][key][0], tracks[name][key][-1], atol=1e-6
            )
        np.testing.assert_allclose(
            tracks["wait"][key][-1], tracks["start"][key][0], atol=1e-6
        )
        np.testing.assert_allclose(
            tracks["start"][key][-1], tracks["walk"][key][30], atol=1e-6
        )
    worst = np.zeros(3)
    for name, channels in tracks.items():
        for speed in [1, 1.2, 1.4, 1.6, 1.65]:
            duration = {
                "walk": 1.2 / speed,
                "start": 0.6 / speed,
                "wait": 3,
                "idle": 4,
            }[name]
            t = np.unique(np.r_[np.arange(0, duration, 1 / 60) / duration, 0, 0.5, 1])

            def sample(key, channels=channels, t=t):
                values = channels[key]
                f = t * (len(values) - 1)
                i = np.minimum(f.astype(int), len(values) - 2)
                return values[i] + (values[i + 1] - values[i]) * (f - i)[:, None]

            for b in (3, 8):
                # Only Z rotations occur in the leg chains. SLERP is linear in angle.
                sole = (points[:, 1] == 0) & (joints[:, 0] == b + 2)
                assert sole.any() and np.all(weights[sole, 0] == 1)
                x, y, _ = sample((0, "translation")).T
                angle = np.zeros_like(t)
                for j in range(b, b + 3):
                    q = channels[j, "rotation"]
                    angle += np.interp(
                        t, np.linspace(0, 1, len(q)), 2 * np.arctan2(q[:, 2], q[:, 3])
                    )
                    length = (
                        -doc["nodes"][j + 1]["translation"][1] if j != b + 2 else 0.06
                    )
                    x += length * np.sin(angle)
                    y -= length * np.cos(angle)
                np.testing.assert_allclose(angle, 0, atol=1e-6)
                planted = np.ones_like(t, dtype=bool)
                if name == "walk":
                    x += 1.2 * t
                    planted = t <= 0.5 if b == 3 else t >= 0.5
                if name == "start":
                    x += 0.3 * t * t
                    if b == 8:
                        worst[2] = max(worst[2], -y.min())
                        continue
                worst = np.maximum(
                    worst, [np.ptp(x[planted]), np.max(abs(y[planted])), -y.min()]
                )
    logging.getLogger(__name__).info(
        "%s mm (drift, height, penetration): %s", path.name, worst * 1000
    )
    assert max(worst) < 0.0002 and worst[2] == 0


def main():
    logging.basicConfig(level=logging.INFO)
    for style in ["scarf", "jacket"]:
        for lod in range(3):
            check(Path(__file__).with_name(f"{style}-{lod}.glb"))


if __name__ == "__main__":
    main()
