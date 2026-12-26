"""Pack eight pedestrians into shared texture pages and distance index streams."""

import gzip
import io
import json
import struct
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image
from v2.export import Input

HERE = Path(__file__).resolve().parent
OUT = HERE / "assets"
BASE = HERE.parent / "population"
PEOPLE = json.loads((BASE / "people.json").read_text())
MIX = [1, 0, 2, 1, 0, 3, 2, 1]
KEYS = ["POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0"]


def picture(source, slot):
    doc = source.doc
    image = doc["images"][doc["textures"][slot["index"]]["source"]]
    return Image.open(io.BytesIO(source.view(image["bufferView"])))


def paste(page, im, x, y, w, h, pad):
    # Extrude the outer pixels to prevent bleeding at lower mip levels.
    tile = np.array(
        im.convert(page.mode).resize(
            (w - 2 * pad, h - 2 * pad), Image.Resampling.LANCZOS
        )
    )
    page.paste(
        Image.fromarray(np.pad(tile, ((pad, pad), (pad, pad), (0, 0)), mode="edge")),
        (x, y),
    )


def pack(source, name, index, hair_id, out=OUT):
    doc = source.doc
    binary = bytearray()
    accessors = []
    views = []

    def store(raw, meta):
        views.append({"buffer": 0, "byteOffset": len(binary), "byteLength": len(raw)})
        binary.extend(raw)
        binary.extend(bytes(-len(binary) % 4))
        accessors.append({**meta, "bufferView": len(views) - 1})
        return len(accessors) - 1

    def add(a):
        meta = {
            "count": len(a),
            "type": {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4"}[a.shape[1]],
            "componentType": {"B": 5121, "H": 5123, "f": 5126}[a.dtype.char],
        }
        if a.shape[1] == 3:
            meta.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        return store(a.tobytes(), meta)

    streams = {}

    def copy(i):
        if i not in streams:
            info = doc["accessors"][i]
            streams[i] = store(source.view(info["bufferView"]), info)
        return streams[i]

    skin = doc["skins"][0]
    skin["inverseBindMatrices"] = copy(skin["inverseBindMatrices"])
    for clip in doc["animations"]:
        for sampler in clip["samplers"]:
            for key in ("input", "output"):
                sampler[key] = copy(sampler[key])
    counts = np.zeros(3, dtype=int)
    primitives = []
    for hair in range(1 + int(len(source.parts) == 3)):
        parts = [2] if hair else range(min(2, len(source.parts)))
        arrays = {k: [] for k in KEYS}
        triangles = []
        offset = 0
        for part in parts:
            for key in KEYS:
                arrays[key].append(source.attribute(part, key))
            uv = arrays["TEXCOORD_0"][-1].copy().clip(0, 1)
            if hair:
                uv = (uv * (1 - 2 / 128) + 1 / 128 + [hair_id % 3, hair_id // 3]) / [
                    3,
                    2,
                ]
            else:
                span = 2 if len(source.parts) == 1 else 1
                uv = (
                    uv * ([span, 1] - np.array([2 / 96, 2 / 96]))
                    + 1 / 96
                    + [(index % 2) * 2 + part, index // 2]
                ) / 4
            arrays["TEXCOORD_0"][-1] = uv.astype("f")
            triangles.append(source.read(source.parts[part]["indices"]) + offset)
            offset += len(arrays["POSITION"][-1])
        attrs = {k: np.concatenate(v) for k, v in arrays.items()}
        indices = np.concatenate(triangles).flatten()
        attributes = np.column_stack(
            [attrs[k] for k in ["TEXCOORD_0", "NORMAL", "WEIGHTS_0"]]
        )
        data = {
            "positions": attrs["POSITION"].flatten().tolist(),
            "indices": indices.tolist(),
            "attributes": attributes.flatten().tolist(),
            "hair": hair,
        }
        reduced = json.loads(
            subprocess.check_output(
                ["node", str(HERE / "simplify.cjs")], input=json.dumps(data).encode()
            )
        )
        levels = [indices, *reduced]
        counts += np.array([len(a) // 3 for a in levels])
        refs = [add(np.asarray(a, dtype="<u2").reshape(-1, 1)) for a in levels]
        primitives.append(
            {
                "attributes": {k: add(a) for k, a in attrs.items()},
                "indices": refs[0],
                "material": hair,
                "extras": {"lod": refs[1:]},
            }
        )
    for k in ["textures", "images"]:
        del doc[k]
    doc.update(
        meshes=[{"primitives": primitives}],
        materials=[{"name": "body"}, {"name": "hair"}][: len(primitives)],
        accessors=accessors,
        bufferViews=views,
        buffers=[{"byteLength": len(binary)}],
    )
    meta = json.dumps(doc, separators=(",", ":"), allow_nan=False).encode()
    meta += b" " * (-len(meta) % 4)
    glb = (
        struct.pack(
            "<4sIII4s", b"glTF", 2, 28 + len(meta) + len(binary), len(meta), b"JSON"
        )
        + meta
        + struct.pack("<I4s", len(binary), b"BIN\0")
        + binary
    )
    raw = gzip.compress(glb, compresslevel=9, mtime=0)
    file = name + ".glb.gz"
    (out / file).write_bytes(raw)
    return {
        "file": file,
        "triangles": counts.tolist(),
        "bytes": len(raw),
        "parts": len(primitives),
    }


def build(groups=None, base=BASE, out=OUT):
    out.mkdir(exist_ok=True)
    if groups is None:
        groups = [PEOPLE] * 4
    files = {}
    manifest = []
    for page, group in enumerate(groups):
        sheets = [Image.new("RGB", (size, size)) for size in [3072, 1536, 768]]
        hair = Image.new("RGBA", (768, 512))
        hair_id = 0
        actors = []
        for i, p in enumerate(group):
            choice = (MIX[i] + page) % len(p["styles"])
            s = p["styles"][choice]
            source = Input(base / s["model"])
            for part in range(min(2, len(source.parts))):
                material = source.doc["materials"][part]
                pbr = material["pbrMetallicRoughness"]
                color = (
                    Image.open(base / s["texture"])
                    if not part and "texture" in s
                    else picture(source, pbr["baseColorTexture"])
                )
                maps = [
                    color,
                    picture(source, material["normalTexture"]),
                    picture(source, pbr["metallicRoughnessTexture"]),
                ]
                if not part and "fabric" in s:
                    maps = s["fabric"](p["key"], maps)
                for sheet, im in zip(sheets, maps, strict=True):
                    size = sheet.width // 4
                    paste(
                        sheet,
                        im,
                        (i % 2 * 2 + part) * size,
                        i // 2 * size,
                        size * (2 if len(source.parts) == 1 else 1),
                        size,
                        size // 96,
                    )
            if len(source.parts) == 3:
                assert hair_id < 6
                im = picture(
                    source,
                    source.doc["materials"][2]["pbrMetallicRoughness"][
                        "baseColorTexture"
                    ],
                )
                paste(hair, im, hair_id % 3 * 256, hair_id // 3 * 256, 256, 256, 2)
            if s["model"] not in files:
                files[s["model"]] = pack(source, Path(s["model"]).stem, i, hair_id, out)
            actors.append({"key": p["key"], "style": choice, **files[s["model"]]})
            hair_id += int(len(source.parts) == 3)
        images = []
        for sheet, kind, quality in zip(
            [*sheets, hair],
            ["color", "normal", "rough", "hair"],
            [91, 90, 80, 93],
            strict=True,
        ):
            filename = f"{kind}-{page}.webp"
            blob = io.BytesIO()
            sheet.save(blob, "WEBP", quality=quality, method=4)
            original = out / f"{kind}-0.webp"
            if page and blob.getvalue() == original.read_bytes():
                filename = original.name
            else:
                (out / filename).write_bytes(blob.getvalue())
            images.append(filename)
        manifest.append({"actors": actors, "images": images})
    return manifest


if __name__ == "__main__":
    (HERE / "pages.json").write_text(json.dumps(build(), indent=2) + "\n")
