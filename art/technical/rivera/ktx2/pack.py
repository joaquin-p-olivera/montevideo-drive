"""Stage optional KHR_texture_basisu GLBs with PNG fallback outside the source tree."""

import hashlib
import json
import logging
import shutil
import struct
import sys
from pathlib import Path

from .encode import HERE, ROOT, sources

EXT = "KHR_texture_basisu"


def upgrade(data, parent, selected):
    end = 20 + struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:end])
    added = {}
    for texture in doc["textures"]:
        idx = texture["source"]
        path = parent / doc["images"][idx]["uri"]
        if path.as_posix() not in selected:
            continue
        if idx not in added:
            added[idx] = len(doc["images"])
            doc["images"].append(
                {"uri": path.with_suffix(".ktx2").name, "mimeType": "image/ktx2"}
            )
        texture.setdefault("extensions", {})[EXT] = {"source": added[idx]}
    if not added:
        return data
    doc.setdefault("extensionsUsed", []).append(EXT)
    header = json.dumps(doc, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    return (
        struct.pack(
            "<4sIII4s",
            b"glTF",
            2,
            20 + len(header) + len(data) - end,
            len(header),
            b"JSON",
        )
        + header
        + data[end:]
    )


def stage(dest):
    if dest.resolve().is_relative_to(ROOT):
        raise ValueError("Use an empty directory outside Rivera")
    dest.mkdir(parents=True, exist_ok=True)
    if any(dest.iterdir()):
        raise ValueError("Expected an empty directory")
    selected = json.loads((HERE / "manifest.json").read_text())
    for key, digest in selected.items():
        if hashlib.sha256((ROOT / key).read_bytes()).hexdigest() != digest:
            raise ValueError(
                f"Stale compressed map for {key}. Regenerate the candidates."
            )
    for path in sources():
        key = path.relative_to(ROOT)
        (dest / key).parent.mkdir(exist_ok=True)
        shutil.copyfile(path, dest / key)
        if key.as_posix() in selected:
            ktx = key.with_suffix(".ktx2")
            shutil.copyfile(HERE / "maps" / ktx, dest / ktx)
    count = delta = 0
    for path in sorted(ROOT.rglob("*.glb")):
        key = path.relative_to(ROOT)
        data = path.read_bytes()
        variant = upgrade(data, key.parent, selected)
        (dest / key).write_bytes(variant)
        count += variant != data
        delta += len(variant) - len(data)
    logging.getLogger(__name__).info("Patched %s GLBs, %s extra bytes", count, delta)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    stage(Path(sys.argv[1]))
