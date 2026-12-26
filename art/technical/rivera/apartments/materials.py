"""Original weathered facade materials. All random fields use a fixed seed."""

import json
import struct

import numpy as np
from PIL import Image

COLORS = {
    "lime": "b8a58a",
    "white": "b7b4ab",
    "brick": "894e39",
    "stone": "776d62",
    "iron": "292e30",
    "wood": "704831",
    "cement": "948e81",
    "screen": "435259",
    "open": "303b40",
    "half": "394144",
    "closed": "534d41",
    "linen": "505451",
    "garage": "504b42",
    "lobby": "252b2c",
    "tile": "2f4b44",
    "shade": "494646",
}
PANES = ("open", "half", "closed", "linen", "lobby")
SIZE = 512


def field(rng, w, h):
    return np.asarray(
        Image.fromarray(rng.standard_normal((h, w)).astype("f")).resize(
            (SIZE, SIZE), Image.Resampling.BICUBIC
        )
    )


def window(key, x, y, cloud):
    # Curtains vary in fullness and pleat spacing. The rear door is in deep shade.
    sky = 1 - y / SIZE
    glass = np.array([27, 31, 32]) + sky[:, :, None] ** 2 * [37, 52, 64]
    relief = np.zeros_like(x)
    if key == "lobby":
        door = (x > 63) & (x < 448) & (y > 91) & (y < 414)
        slats = np.where((x % 13) < 3, 5, 30 + 6 * np.cos(x * 0.98))
        glass += door[:, :, None] * slats[:, :, None] * [1, 0.54, 0.19]
        glass[(abs(x - 256) < 74) & (abs(y - 126) < 3)] = [193, 170, 129]
        glass += np.exp(-((x - 256) ** 2 / 6200 + (y - 126) ** 2 / 1200))[
            :, :, None
        ] * [68, 43, 18]
        glass[(y > 417) & (y < 465)] *= 1.45
    else:
        u = x + 6 * np.sin(0.03 * x + 0.005 * y) + 4 * np.sin(0.009 * y)
        folds = (
            1
            + 0.22 * np.cos(u * 0.29)
            + 0.09 * np.sin(u * 0.58)
            + 0.12 * np.cos(u * 0.12)
        )
        width = {"open": 43, "half": 129, "closed": 88, "linen": 203}[key]
        drape = (u < width + 13 * np.cos(y * 0.012)) | (
            u > SIZE - width * 0.73 + 9 * np.sin(y * 0.01)
        )
        glass += drape[:, :, None] * folds[:, :, None] * [58, 53, 44]
        shutter = y < {"open": 42, "half": 205, "closed": 458, "linen": 74}[key]
        slats = 128 + 11 * np.sin(y * 0.69) - 45 * (y % 9 < 1.6) + cloud * 5
        glass[shutter] = slats[shutter, None] * [1, 0.966, 0.87]
        relief[shutter] = 0.36 * np.sin(y[shutter] * 0.69)
    edge = np.minimum.reduce([x, y, 511 - x, 511 - y, abs(x - 256) + 13])
    glass *= np.clip(0.38 + edge / 90, 0.42, 1)[:, :, None]
    glass[edge < 21] = [34, 34, 31]
    glass[(edge > 19) & (edge <= 21)] = [128, 122, 109]
    relief[edge < 21] = 1.3
    return glass, relief


def material(key, rng):
    y, x = np.indices((SIZE, SIZE), dtype=float)
    cloud = field(rng, 6, 6)
    grain = field(rng, 512, 512)
    grit = field(rng, 140, 140)
    streak = field(rng, 88, 3)
    patch = field(rng, 25, 26)
    noise = cloud * 6 + patch * 4 + grit * 5 + grain * 6
    tone = np.array(list(bytes.fromhex(COLORS[key])))
    color = tone + noise[:, :, None]
    height = grit * 0.15 + grain * 0.15
    rough = 198 + noise * 1.4
    metal = 0
    if key in PANES:
        color, height = window(key, x, y, cloud)
        color += (grain + streak + patch)[:, :, None]
        rough = 62 + noise * 0.55
    elif key in ("brick", "stone", "tile"):
        pitch, row = {"brick": (39, 13), "stone": (96, 49), "tile": (23, 23)}[key]
        v = y + grit * 0.23 + grain * 0.14
        j = np.floor(v / row).astype(int)
        u = x + (j % 2) * (pitch / 2 if key == "brick" else 0) + grit * 0.28
        i = np.floor(u / pitch).astype(int)
        edge = np.minimum.reduce([u % pitch, pitch - u % pitch, v % row, row - v % row])
        joint = np.clip((1.6 - edge) * 1.35, 0, 1)
        shades = rng.normal(0, 13, (46, 46))[j, i]
        color += shades[:, :, None] * [1, 0.78, 0.64]
        mortar = [119, 108, 92] if key == "brick" else [54, 53, 47]
        color = color * (1 - joint[:, :, None]) + joint[:, :, None] * (
            mortar + noise[:, :, None]
        )
        height += 0.85 * np.clip(edge, 0, 3) + 0.014 * shades
        color -= (np.maximum(0, streak + cloud * 0.65) * 11)[:, :, None]
        if key == "tile":
            rough -= 94
    elif key in ("white", "lime", "cement", "shade"):
        # Water collects on copings and runs down in narrow irregular channels.
        run = np.maximum(0, field(rng, 50, 1) + 0.42 * streak + 0.17 * grit)
        damp = np.exp(-np.maximum(0, y + 9 * patch) / (23 + run * 68))
        dirt = np.clip(0.58 * run + 0.22 * patch + 0.25 * cloud + 0.15 * grain, 0, 1.5)
        stains = dirt * damp * 39 + np.maximum(0, cloud + patch * 0.4 - 0.42) * 11
        chips = np.clip(
            grit * 0.7 + grain * 0.4 + patch * 0.5 + stains * 0.026 - 2, 0, 1
        )
        color -= stains[:, :, None] * [0.91, 0.97, 1] + chips[:, :, None] * 52
        color -= np.exp(-abs(y - 489) / 23)[:, :, None] * [14, 16, 18]
        height += 0.22 * patch - chips * 1.5
        rough += chips * 26 - stains * 0.42
    elif key == "garage":
        rib = y % 18
        seam = np.minimum.reduce([x % 159, 159 - x % 159, abs(x - 249)])
        height += np.clip(rib / 3, 0, 1) * 1.7 + np.maximum(0, 3 - seam)
        color += (
            0.36 * noise
            - 29 * (rib < 3)
            + 15 * (rib == 4)
            - 18 * (seam < 5)
            - 18 * (y / 512) ** 5
        )[:, :, None]
        rough -= 54
        metal = 68
    elif key == "wood":
        rings = field(rng, 114, 3)
        color += (rings * 9 - 36 * (x % 25 < 2))[:, :, None]
        height += 0.13 * rings - (x % 25 < 2) * 1.2
        rough -= 41
    elif key == "screen":
        color = tone + ((0.5 - y / 512) * 34 + cloud * 3 + streak * 2 + grain)[
            :, :, None
        ] * [0.8, 1, 1.12]
        color[(x % 118 < 4) | (y < 24)] = [31, 37, 39]
        rough = 73 + noise * 0.47
        height *= 0.03
    else:
        rough -= 65
        metal = 111

    # Downsample the relief and roughness fields independently of the paint.
    def half(a):
        return a.reshape(256, 2, 256, 2).mean(axis=(1, 3))

    dy, dx = np.gradient(half(height))
    normal = np.stack([-dx, dy, np.ones_like(dx)], axis=2)
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    surface = np.zeros_like(normal)
    surface[:, :, 1] = np.round(half(rough) / 8) * 8
    surface[:, :, 2] = metal
    return color, surface, 127.5 * (normal + 1)


def atlas(output, rects, sample=material):
    rng = np.random.default_rng(450)
    images = [Image.new("RGB", (n, n)) for n in (2048, 1024, 1024)]
    for key in COLORS:
        x, y, _, _ = rects[key]
        for target, array in zip(images, sample(key, rng), strict=True):
            scale = target.width // 1024
            target.paste(
                Image.fromarray(np.clip(array, 0, 255).astype("B")),
                (x * scale, y * scale),
            )
    for name, img in zip(("paint", "surface", "normal"), images, strict=True):
        img.quantize(256, dither=Image.Dither.NONE).save(output / f"{name}.png")


def add_normal(path):
    # Extend only this kit's GLB JSON. Preserve the shared exporter's BIN chunk.
    data = path.read_bytes()
    end = 20 + struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:end])
    doc["images"].append({"uri": "normal.png"})
    doc["textures"].append({"source": 2})
    doc["materials"][0]["normalTexture"] = {"index": 2, "scale": 0.77}
    header = json.dumps(doc, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    path.write_bytes(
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
