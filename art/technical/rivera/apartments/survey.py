"""Measure oriented envelopes of reference meshes centered inside the Rivera crop."""

import gzip
import json
import logging
from pathlib import Path

import numpy as np

DATA = Path(__file__).resolve().parents[4] / "pipeline/reference/rivera"


def survey():
    with gzip.open(DATA / "world.json.gz") as f:
        world = json.load(f)
    center = json.loads((DATA / "rivera.json").read_text())["audit"]["center"]
    for tile in world["tiles"]:
        path = DATA / (tile["assets"]["buildings"]["path"] + ".gz")
        if not path.exists():
            continue
        with gzip.open(path) as f:
            f.seek(12)
            size = int.from_bytes(f.read(4), "little")
            f.read(4)
            doc = json.loads(f.read(size))
            f.read(8)
            data = f.read()
        for node in doc["nodes"]:
            pieces = []
            for prim in doc["meshes"][node["mesh"]]["primitives"]:
                a = doc["accessors"][prim["attributes"]["POSITION"]]
                view = doc["bufferViews"][a["bufferView"]]
                assert a["componentType"] == 5126 and "byteStride" not in view
                pieces.append(
                    np.frombuffer(
                        data,
                        "<f4",
                        a["count"] * 3,
                        view.get("byteOffset", 0) + a.get("byteOffset", 0),
                    ).reshape(-1, 3)
                )
            xyz = np.vstack(pieces)
            plan = xyz[:, [0, 2]]
            mid = (plan.min(0) + plan.max(0)) / 2
            if max(abs(mid * [1, -1] + tile["origin"][:2] - center)) > 150:
                continue
            # Approximate the minimum area rectangle to one degree.
            angle = np.deg2rad(np.arange(90))
            axes = np.array([np.cos(angle), np.sin(angle)])
            w = np.ptp(plan @ axes, axis=0)
            d = np.ptp(plan @ np.array([-axes[1], axes[0]]), axis=0)
            i = np.argmin(w * d)
            yield (
                round(float(np.ptp(xyz[:, 1])), 2),
                node["name"],
                *sorted([round(float(w[i]), 2), round(float(d[i]), 2)]),
            )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    for record in sorted(survey(), reverse=True):
        logging.getLogger(__name__).info("%s", record)
