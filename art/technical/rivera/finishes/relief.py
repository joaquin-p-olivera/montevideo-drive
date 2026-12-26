"""Weather selected opaque swatches and export their tangent-space relief."""

import numpy as np
from PIL import Image

MINERAL = {
    "lime",
    "plinth",
    "concrete",
    "lip",
    "runoff",
    "wall",
    "stucco",
    "sill",
    "render",
    "cap",
    "stone",
    "floor",
    "slate",
    "base",
}
TIMBER = {"wood", "oak", "cedar", "panel", "post", "edge"}
METAL = {
    "iron",
    "steel",
    "silver",
    "bronze",
    "aluminium",
    "ink",
    "roof",
    "zinc",
    "rolled",
    "slat",
    "jade",
    "patina",
    "seam",
    "seat",
}


def field(rng, size, w, h):
    return np.asarray(
        Image.fromarray(rng.normal(size=(h, w)).astype("f")).resize(
            size, Image.Resampling.BICUBIC
        )
    )


def treatment(family, key, paint, mr, rng):
    h, w = paint.shape[:2]
    y, x = np.mgrid[:h, :w]
    u, v = (x - 7) / (w - 14), (y - 7) / (h - 14)
    edge = np.minimum.reduce([u, 1 - u, v, 1 - v])
    grain = rng.normal(size=(h, w))
    cloud = field(rng, (w, h), 7, 6)
    grit = field(rng, (w, h), 83, 85)
    flow = field(rng, (w, h), 46, 3)
    height = np.zeros_like(grain)
    color = paint[:, :, :3]
    rough = mr[:, :, 1]
    if family == "sidewalks":
        # Follow the existing split slabs, cracks, ribs and tactile bumps.
        height = (color.mean(2) - np.median(color.mean(2))) * 0.014
        height += np.clip(edge * 60, 0, 1) * 1.35
        low = np.maximum(0, -height)
        aggregate = grit * 6 + grain * 4
        soil = np.clip(cloud + 0.42 * grit + 0.21 * grain - 0.3, 0, 2)
        color *= 0.89
        color += (aggregate - soil * 13 - low * 14)[:, :, None]
        rough += 12 * soil - 9 * cloud
    elif key == "brick" and family in ("fences", "garages"):
        # Use the measured pier and wall spans. Four courses per ~31 cm.
        cols, rows = (3, 28) if family == "garages" else (10, 7)
        row = v * rows + 0.021 * grit
        col = u * cols + 0.5 * (np.floor(row) % 2) + 0.005 * grain
        joints = np.minimum(abs((row + 0.5) % 1 - 0.5), 3 * abs((col + 0.5) % 1 - 0.5))
        depth = np.clip((joints - 0.025) * 10, 0, 1)
        shade = rng.normal(0, 15, (rows + 6, cols + 6))[
            np.floor(row).astype(int), np.floor(col).astype(int)
        ]
        face = [146, 83, 58] + shade[:, :, None] * [1, 0.78, 0.56]
        grime = (
            np.maximum(flow * 0.55 + cloud * 0.5, 0) * 10 + 21 * np.maximum(v, 0) ** 7
        )
        color[:] = face * depth[:, :, None] + [126, 116, 98] * (1 - depth[:, :, None])
        color += (grit * 6 + grain * 6 - grime)[:, :, None]
        rough[:] = 184 + grit * 12 + cloud * 10 + 24 * (1 - depth)
        height = depth * 1.9 + shade * 0.008 + grit * 0.16 + grain * 0.12
    elif key in MINERAL and not (family == "windows" and key == "slate"):
        # Capillary staining at grade and rain below the coping.
        wet = np.maximum(0, 0.72 * flow + 0.21 * grit + 0.27 * cloud)
        drip = wet * np.exp(-np.maximum(0, v) / (0.09 + 0.19 * wet))
        damp = np.clip(0.62 * cloud + grit * 0.19 + 0.48, 0, 1) * np.maximum(0, v) ** 5
        pits = np.clip(grain * 0.65 + grit * 0.44 + cloud * 0.36 - 1.35, 0, 1)
        wash = cloud * 8 + grit * 5 + grain * 3 - 28 * drip - 23 * damp - 37 * pits
        color *= 0.86 if key not in ("lip", "runoff", "wall") else 0.8
        color += wash[:, :, None] * [0.97, 1, 1.04]
        height = 0.24 * grit + 0.16 * grain - pits * 1.4 - 0.17 * drip
        rough += 14 * pits - 21 * damp + grit * 8
    elif key in TIMBER:
        along, across = (
            (u, v)
            if (family == "stops" and key != "post") or family == "windows"
            else (v, u)
        )
        knot = np.exp(-((across - 0.33) ** 2 * 95 + (along - 0.61) ** 2 * 43))
        phase = across * 170 + np.sin(along * 6 + across * 13) * 2 + 16 * knot
        fibers = np.sin(phase) + 0.55 * np.sin(2.18 * phase + cloud)
        patina = np.clip(cloud + 0.48 * grit - 0.5, 0, 1)
        color *= np.array([0.82, 0.87, 0.93])
        color += (10 * fibers - 27 * knot + 4 * grain)[:, :, None] + patina[
            :, :, None
        ] * [4, 10, 14]
        height = 0.21 * fibers + 0.09 * grain - 0.45 * knot
        rough += patina * 24 + 6 * fibers
    elif key in METAL:
        abrasion = np.clip(
            0.42 * grain
            + 0.48 * grit
            + 0.5 * flow
            + np.exp(-np.maximum(0, edge) * 16)
            - 1.45,
            0,
            1,
        )
        color *= 0.91
        color += (
            abrasion[:, :, None] * [44, 29, 12] + (3 * flow + 1.6 * grain)[:, :, None]
        )
        height = 0.085 * grain - 0.41 * abrasion
        rough += abrasion * 36 + cloud * 9
        if key == "rolled":
            height += 0.65 * np.sin(24 * v * 2 * np.pi)
    elif family == "awnings" and key in ("canvas", "wine", "linen", "binding"):
        thread = np.sin(x * 1.46) + np.cos(y * 1.55)
        fade = np.clip(cloud * 0.36 + 0.44, 0, 1)
        color *= 0.84
        color += (4 * thread + 15 * fade - 17 * np.maximum(v, 0) ** 5 + 4 * flow)[
            :, :, None
        ]
        rough += 12 * fade
        height = 0.09 * thread + 0.12 * flow
    elif family == "entrances" and key in ("tile", "clay"):
        height = np.clip(np.minimum((u * 2) % 1, (v * 8) % 1) * 13, 0, 1) + grit * 0.08
        color *= 0.86
        rough += cloud * 15
    return height


def refine(output, family, rects, paint, surface):
    """Run once on the source atlases before palette reduction, never on PNG output."""
    rng = np.random.default_rng(455)
    normal = Image.new("RGB", (512, 512), (128, 128, 255))
    for key, (x, y, w, h) in rects.items():
        bounds = (x, y, x + w, y + h)
        rgb = np.asarray(paint.crop(bounds), dtype=float)
        mr = np.asarray(surface.crop(bounds), dtype=float)
        relief = treatment(family, key, rgb, mr, rng)
        if not relief.any():
            continue
        for img, arr in ((paint, rgb), (surface, mr)):
            img.paste(Image.fromarray(np.clip(arr, 0, 255).astype("B")), (x, y))
        # Filter per swatch before computing slopes to avoid boundary bleeding.
        small = relief.reshape(h // 2, 2, w // 2, 2).mean(axis=(1, 3))
        dy, dx = np.gradient(small)
        n = np.stack([-dx, dy, np.ones_like(dx)], axis=-1)
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        normal.paste(
            Image.fromarray(np.rint(127.5 * (n + 1)).astype("B")), (x // 2, y // 2)
        )
    normal.quantize(128, dither=Image.Dither.NONE).save(output / "normal.png")
