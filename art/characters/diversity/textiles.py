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
        # Sol's woven jacket. Dyed bands cross the body and both sleeves.
        cloth = (y > 223) & (y < 381) | ((abs(x - 384) < 129) & (y > 71) & (y < 565))
        cloth &= (value < 138) & (value > 12) & (base[:, :, 0] > base[:, :, 2] + 5)
        rows = (y + 3 * np.sin(x * 0.039)) % 92
        dye = np.tile([147.0, 59.0, 49.0], (size, size, 1))
        dye[rows < 49] = [38, 103, 99]
        dye[(rows < 8) | (abs(rows - 49) < 4)] = [235, 159, 71]
        dye[abs(abs(x % 42 - 21) + abs(rows - 28) - 14) < 3] = [233, 198, 144]
        dye[(rows > 63) & (rows < 80)] = [91, 41, 67]
        base[cloth] = (
            dye[cloth] * ((value / 62) ** 0.72 * (1 + 0.064 * weave))[cloth, None]
        )
    rough[cloth] = 228
    return [
        Image.fromarray(np.clip(base, 0, 255).astype("uint8")),
        maps[1],
        Image.fromarray(rough),
    ]
