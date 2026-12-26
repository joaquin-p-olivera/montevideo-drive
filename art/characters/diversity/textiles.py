"""Procedural fabric layers in Rocketbox body UV space (before atlas padding)."""

import numpy as np
from PIL import Image


def fabric(key, maps):
    # Preserve the original normals, seam shadows, hands and skin.
    size = 752
    y, x = np.mgrid[:size, :size] + 8
    base = np.asarray(maps[0].resize((size, size)), dtype=float)
    value = base.mean(axis=2)
    rough = np.asarray(maps[2].convert("RGB").resize((size, size))).copy()
    rng = np.random.default_rng(454)

    def grain(n):
        return np.array(
            Image.fromarray(rng.standard_normal((n, n)).astype("f")).resize(
                (size, size), Image.Resampling.BICUBIC
            )
        )

    weave = grain(size)
    if key == "m05":
        # Jacket and trouser islands. Faded canvas, abrasion on pockets and
        # cuffs, hand-sewn repairs and ingrained dirt at the hems.
        coat = (abs(x - 384) < 166) & (y < 571) & (base[:, :, 0] > base[:, :, 1] + 7)
        pants = (abs(x - 384) > 224) & (y < 323)
        sleeves = (abs(x - 384) > 193) & (y > 326) & (y < 622)
        cloth = coat | pants | sleeves
        stain = grain(13) * 0.17 + grain(43) * 0.15 + grain(119) * 0.09 + weave * 0.065
        shade = np.clip(1 + stain, 0.34, 1.43)
        for mask, tint, ref in [
            (coat, [112, 91, 65], 180),
            (pants, [72, 76, 77], 56),
            (sleeves, [84, 82, 67], 53),
        ]:
            base[mask] = np.outer((value[mask] / ref) ** 0.8 * shade[mask], tint)
        dirt = np.clip(stain - 0.08, 0, 0.7)
        base[cloth] = base[cloth] * (1 - dirt[cloth, None]) + dirt[cloth, None] * [
            139,
            109,
            72,
        ]
        for u, v, w, h, tilt, color in [
            (304, 507, 33, 24, 0.16, [59, 61, 54]),
            (471, 401, 24, 16, -0.09, [159, 132, 94]),
            (103, 162, 34, 25, -0.19, [122, 102, 73]),
            (662, 174, 29, 18, 0.16, [44, 48, 46]),
            (81, 486, 29, 42, 0.27, [123, 93, 65]),
        ]:
            a = x - u + tilt * (y - v)
            b = y - v - tilt * (x - u)
            edge = np.maximum(abs(a) - w, abs(b) - h) + weave * 0.88
            patch = (edge < 0) & cloth
            base[patch] = np.outer(shade[patch], color)
            base[(abs(edge + 4) < 1.3) & ((a + b) % 8 < 5) & patch] = [193, 169, 125]
    else:
        # F04 body UV islands. Keep the zip, folds, hands and soles intact.
        side = abs(x - 384)
        jacket = ((y > 222) & (y < 389)) | ((side < 132) & (y > 68) & (y < 566))
        jacket &= (value < 150) & (value > 11) & (base[:, :, 0] > base[:, :, 2] + 4)
        trousers = (side > 139) & (y > 422) & (value > 5)
        shoes = (side > 122) & (side < 256) & (y < 218) & (value > 5)
        cloth = jacket | trousers | shoes
        dye = np.tile([194.0, 36.0, 93.0], (size, size, 1))
        # Contrast yoke and twin sleeve piping.
        dye[y > 430] = [43, 31, 55]
        dye[(side > 132) & (abs(y - 309) < 28)] = [47, 33, 57]
        dye[(side > 132) & (abs(abs(y - 309) - 11) < 5)] = [249, 224, 221]
        dye[trousers] = [34, 33, 51]
        stripe = abs(side - 252)
        dye[trousers & (stripe < 11)] = [210, 42, 100]
        dye[trousers & (abs(stripe - 12) < 3)] = [240, 222, 220]
        dye[shoes] = [218, 212, 206]
        dye[shoes & (abs(y - 153) < 9)] = [205, 43, 99]
        ref = np.where(trousers, 104, np.where(shoes, 26, 63))
        shade = np.clip((value / ref) ** 0.65, 0.48, 1.45)
        base[cloth] = dye[cloth] * (shade * (1 + 0.036 * weave))[cloth, None]
    rough[cloth] = 228
    return [
        Image.fromarray(np.clip(base, 0, 255).astype("uint8")),
        maps[1],
        Image.fromarray(rough),
    ]
