"""Fit four wardrobes to the local Female_Adult_09, retaining its native clips."""

import io
import json
import logging
import struct
from pathlib import Path

import numpy as np
from PIL import Image

from v2.export import Input

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[2] / "web/public/models/buceo/rocketbox/resident.glb"
# Coat, pants, shift of lower edge (metres).
STYLES = {
    "plaid": ([137, 49, 51], [43, 44, 52], 0.112),
    "harbor": ([24, 82, 87], [59, 80, 104], 0.022),
    "sand": ([169, 124, 78], [59, 47, 41], -0.035),
    "sailor": ([209, 199, 169], [35, 53, 78], 0.147),
}


def cloth(source, style):
    color, pants, _ = STYLES[style]
    raw = source.view(source.doc["images"][1]["bufferView"])
    rgb = np.array(Image.open(io.BytesIO(raw)), dtype=np.float32)
    value = rgb.mean(2)
    size = len(rgb)
    v, u = (np.arange(size)[:, None] / size, np.arange(size)[None, :] / size)
    # The authored UV plate has mirrored trouser legs and sleeves.
    edge = np.minimum(u, 1 - u)
    trouser = (edge < 0.307) & (v > 0.516) & (v < 0.998)
    sleeve = (v > 0.28) & (v < 0.516) & (edge < 0.35)
    fabric = ((edge > 0.338) & (v < 0.911)) | sleeve
    # Keep blouse, open neckline and necklace.
    fabric &= (value < 135) & (rgb[:, :, 0] < rgb[:, :, 1] * 1.32)
    shade = (value / 72) ** 0.91
    if style == "plaid":
        for axis in (u, v):
            line = axis * 19 % 1
            shade *= np.where(line < 0.31, 0.66, 1)
            shade += np.where(abs(line - 0.51) < 0.027, 0.36, 0)
    if style == "sailor":
        bands = np.where(sleeve, edge, v)
        dark = ((bands * 22) % 1 < 0.33) & fabric
        shade[dark] *= 0.245
    rgb[fabric] = shade[fabric, None] * color
    rgb[trouser] = (value[trouser, None] / 19) ** 0.68 * pants
    # Dedicated swatches in the unused gap between the shoe and back panel.
    for y, swatch in [
        (0.05, [189, 81, 39]),
        (0.10, [64, 38, 25]),
        (0.15, [226, 172, 87]),
    ]:
        rgb[
            int((y - 0.018) * size) : int((y + 0.018) * size),
            int(0.31 * size) : int(0.335 * size),
        ] = swatch
    # Knit ribs and narrow ochre bands across the scarf folds.
    patch = rgb[
        int(0.032 * size) : int(0.068 * size), int(0.31 * size) : int(0.335 * size)
    ]
    py, px = np.indices(patch.shape[:2])
    patch *= (0.86 + 0.14 * np.cos(px * 1.35) + 0.05 * np.sin(py * 1.9))[..., None]
    patch[(py % 17) < 3] *= [1.2, 1.8, 2.2]
    stream = io.BytesIO()
    Image.fromarray(np.clip(rgb, 0, 255).astype("uint8")).save(
        stream, format="JPEG", quality=94, subsampling=0, optimize=True
    )
    return stream.getvalue()


def trim(streams, faces, rows, swatch, bones, blend, n=32, drape=False):
    """Closed, skinned elliptical sections. Each row is y, radii and depth offset."""
    first = len(streams["POSITION"])
    points = []
    for k, (y, rx, rz, cz) in enumerate(rows):
        for i in range(n):
            angle = 2 * np.pi * i / n
            x = rx * np.cos(angle)
            z = cz + rz * np.sin(angle)
            drop = (
                (0.073 * max(0, np.sin(angle)) + 0.018 * np.sin(angle * 2 + k * 0.25))
                if drape
                else 0
            )
            points.append([x, y - drop, z])
    triangles = []
    for k in range(len(rows)):
        for i in range(n):
            p = k * n + i
            q = k * n + (i + 1) % n
            r = ((k + 1) % len(rows)) * n + i
            s = ((k + 1) % len(rows)) * n + (i + 1) % n
            triangles.extend([(p, r, q), (q, r, s)])
    f = np.array(triangles)
    a, b, c = np.array(points)[f].transpose(1, 0, 2)
    normals = np.zeros_like(points)
    for i in range(3):
        np.add.at(normals, f[:, i], np.cross(b - a, c - a))
    normals /= np.linalg.norm(normals, axis=1)[:, None]
    tex = np.tile([0.322, swatch], (len(points), 1))
    if drape:
        t = np.arange(len(points))
        tex[:, 0] += 0.009 * np.cos(t * 2 * np.pi / 8)
        tex[:, 1] += 0.013 * np.sin((t // n) * 2 * np.pi / len(rows))
    extra = {
        "POSITION": points,
        "NORMAL": normals,
        "JOINTS_0": np.tile([*bones, 0, 0], (len(points), 1)),
        "WEIGHTS_0": np.tile([1 - blend, blend, 0, 0], (len(points), 1)),
        "TEXCOORD_0": tex,
    }
    for key, arr in extra.items():
        streams[key] = np.vstack(
            [streams[key], np.asarray(arr, dtype=streams[key].dtype)]
        )
    faces.append(f + first)


def tailor(style):
    source = Input(SOURCE)
    doc = source.doc
    part = source.parts[0]
    streams = {key: source.attribute(0, key).copy() for key in part["attributes"]}
    points = streams["POSITION"]
    assert len(points) == 3478
    faces = [source.read(part["indices"]).reshape(-1, 3)]
    # Torso, lining and fitted shirt share a hem. Exclude hands and pants.
    x, y, z = points.T
    ids = np.arange(len(points))
    panel = (ids >= 855) & (ids < 2140) & (y < 1.06) & (abs(x) < 0.21)
    amount = np.clip((1.055 - y) / 0.323, 0, 1) * panel
    y += amount * STYLES[style][2]
    z += amount * np.where(z > 0, 0.008, -0.006)
    if style == "harbor":
        trim(
            streams,
            faces,
            [
                (1.402, 0.096, 0.10, -0.046),
                (1.427, 0.139, 0.147, -0.041),
                (1.452, 0.128, 0.134, -0.043),
                (1.473, 0.132, 0.138, -0.045),
                (1.506, 0.103, 0.121, -0.05),
                (1.51, 0.073, 0.078, -0.05),
            ],
            0.05,
            (3, 4),
            0.22,
            drape=True,
        )
    if style == "sand":
        trim(
            streams,
            faces,
            [
                (1.071, 0.135, 0.104, -0.008),
                (1.071, 0.149, 0.124, -0.008),
                (1.113, 0.141, 0.121, -0.008),
                (1.113, 0.135, 0.102, -0.008),
            ],
            0.10,
            (1, 2),
            0.29,
        )
        trim(
            streams,
            faces,
            [
                (1.085, 0.149, 0.124, -0.008),
                (1.085, 0.152, 0.126, -0.008),
                (1.09, 0.151, 0.126, -0.008),
                (1.09, 0.148, 0.124, -0.008),
            ],
            0.15,
            (1, 2),
            0.29,
        )
    replacements = {doc["images"][1]["bufferView"]: cloth(source, style)}
    for key, i in {**part["attributes"], "indices": part["indices"]}.items():
        array = (
            np.vstack(faces).astype("<u2").reshape(-1, 1)
            if key == "indices"
            else streams[key]
        )
        acc = doc["accessors"][i]
        acc["count"] = len(array)
        if "min" in acc:
            acc.update(min=array.min(0).tolist(), max=array.max(0).tolist())
        replacements[acc["bufferView"]] = array.tobytes()
    binary = bytearray()
    for i, view in enumerate(doc["bufferViews"]):
        payload = replacements[i] if i in replacements else source.view(i)
        view.update(byteOffset=len(binary), byteLength=len(payload))
        binary.extend(payload)
        binary.extend(bytes(-len(binary) % 4))
    doc["buffers"][0]["byteLength"] = len(binary)
    doc["asset"]["generator"] = "Montevideo Drive P3D / resident"
    meta = json.dumps(doc, allow_nan=False, separators=(",", ":")).encode()
    meta += b" " * (-len(meta) % 4)
    path = HERE / f"{style}.glb"
    path.write_bytes(
        struct.pack(
            "<4sIII4s", b"glTF", 2, 28 + len(meta) + len(binary), len(meta), b"JSON"
        )
        + meta
        + struct.pack("<I4s", len(binary), b"BIN\0")
        + binary
    )
    logging.getLogger(__name__).info(
        "%s %d triangles, %d bytes",
        style,
        sum(doc["accessors"][p["indices"]]["count"] for p in source.parts) // 3,
        path.stat().st_size,
    )


def main():
    logging.basicConfig(level=logging.INFO)
    for style in STYLES:
        tailor(style)


if __name__ == "__main__":
    main()
