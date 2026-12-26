"""Photograph both four-shop rows from the same cameras, with KTX2 enabled."""

import sys
import tempfile
from pathlib import Path

from ..displays.capture import DOCS, render

SHOPS = ("pharmacy", "bakery", "cafe", "fashion")


def poses(lod):
    if lod == 0:
        for i, shop in enumerate(SHOPS):
            x = (i - 1.5) * 5.4
            side = -1 if shop in ("pharmacy", "cafe") else 1
            yield shop, [x, 0, 3.65, 0.08, 1.56, 1.73, 1.02]
            yield (
                shop + "-detail",
                [x + side * 0.62, -0.34, 2.56, -side * 0.19, 1.49, 1.36, 0.81],
            )
        yield "approach", [0, 0, 9.4, -0.67, 1.32, 1.65, 0.88]
    else:
        d = 15 if lod == 1 else 40
        yield f"row-{d}", [0, 0, d, 0, 1.46, 1.72, 0.83 if lod == 1 else 0.42]


if __name__ == "__main__":
    for phase in sys.argv[2:] or ("before", "after"):
        with tempfile.TemporaryDirectory() as tmp:
            render(
                Path(tmp),
                Path(sys.argv[1]).resolve(),
                family={"before": "displays", "after": "shops"}[phase],
                shops=SHOPS,
                docs=DOCS.parent / "shops" / phase,
                cameras=poses,
            )
