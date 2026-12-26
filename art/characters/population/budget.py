"""Upper estimate for the currently requested textures, independent of file size."""

import io
import json
import logging

from PIL import Image
from v2.export import Input

from .check import HERE

LOG = logging.getLogger(__name__)


def texture_bytes(source):
    with Image.open(source) as image:
        w, h = image.size
    size = 0
    while True:
        size += 4 * w * h
        if w == h == 1:
            return size
        w, h = max(1, w // 2), max(1, h // 2)


def cost(style):
    file = HERE / style["model"]
    asset = Input(file)
    doc = asset.doc
    active = sum(
        texture_bytes(io.BytesIO(asset.view(i["bufferView"]))) for i in doc["images"]
    )
    extra = texture_bytes(HERE / style["texture"]) if "texture" in style else 0
    triangles = sum(len(asset.read(part["indices"])) // 3 for part in asset.parts)
    return [
        triangles,
        len(asset.parts),
        file.stat().st_size + style.get("extra", 0),
        active,
        active + extra,
    ]


def report(name, values):
    tri, parts, total, active, loaded = values
    LOG.info(
        "%s %d triangles %d parts %d bytes %.2f MiB active %.2f MiB incl. original maps",
        name,
        tri,
        parts,
        total,
        active / 2**20,
        loaded / 2**20,
    )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    report("jacket-0", cost({"model": "../jacket-0.glb"}))
    people = json.loads((HERE / "people.json").read_text())
    group = []
    for p, i in zip(people, [1, 0, 2, 1, 0, 3, 2, 1], strict=True):
        row = cost(p["styles"][i])
        report(p["key"], row)
        group.append(row)
    report("group", [sum(col) for col in zip(*group, strict=True)])
