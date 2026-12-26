"""Build the four portrait atlases from the same source GLBs as the cast.
Run from art/characters with python -m diversity.portrait.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image
from crowd.build import BASE, PEOPLE, Input, paste, picture

HERE = Path(__file__).resolve().parent
OUT = HERE / "portraits"


def source_for(page, actor):
    key = actor["key"]
    if page:
        return Input(HERE.parent / "target/diversity" / (key + ".glb"))
    original = next(p for p in PEOPLE if p["key"] == key)
    return Input(BASE / original["styles"][actor["style"]]["model"])


def surface(source):
    # Standard Rocketbox head layout. Keep the original variation, soften
    # the broad skin highlight and reserve the tightest lobe for the cornea.
    slot = source.doc["materials"][1]["pbrMetallicRoughness"]
    base = np.asarray(picture(source, slot["metallicRoughnessTexture"]).convert("L"), float)
    y, x = np.indices(base.shape) / np.array(base.shape)[:, None, None]
    face = np.clip(152 + .48 * (base - 128), 123, 210)
    lips = np.exp(-(((x-.5)/.046)**2 + ((y-.403)/.019)**2))
    eye = np.hypot(x-.263, y-.932)
    rough = np.where(eye < .06, 83, face - 32*lips)
    return Image.fromarray(rough.astype('uint8'))


def build():
    OUT.mkdir(exist_ok=True)
    for page, group in enumerate(json.loads((HERE / "cast.json").read_text())):
        directory = HERE / "assets" if page else HERE.parent / "crowd/assets"
        previous = Image.open(directory / group["images"][2])
        rough = previous.convert("RGB")
        hair = Image.new("RGBA", (1152, 768))
        hair_id = 0
        for i, actor in enumerate(group["actors"]):
            source = source_for(page, actor)
            if len(source.parts)>1:
                paste(rough, surface(source), (i%2*2+1)*192, i//2*192, 192, 192, 2)
            if len(source.parts)==3:
                slot = source.doc["materials"][2]["pbrMetallicRoughness"]
                paste(hair, picture(source, slot["baseColorTexture"]), hair_id%3*384,
                      hair_id//3*384, 384, 384, 3)
                hair_id += 1
        rough.save(OUT / f"rough-{page}.webp",quality=90,method=6)
        hair.save(OUT / f"hair-{page}.webp",quality=92,method=6)


if __name__ == "__main__":
    build()
