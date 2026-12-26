"""Compare two versions of the same eight-storey building in the apartment rig."""

import sys
import tempfile
from pathlib import Path

from ..displays.capture import DOCS, render


def poses(lod):
    if lod == 0:
        yield "street", [0, 0, 28, -0.14, 1.6, 11.8, 0.90]
        yield "drive", [0, 0, 14, -1.03, 1.32, 4.2, 0.87]
        yield "entry", [0, 0, 5, 0.32, 1.6, 2.2, 0.89]
        yield "balcony", [0, 0, 9, -0.28, 1.65, 6.1, 0.66]
    else:
        yield f"lod{lod}", [0, 0, 45 if lod == 1 else 85, 0.12, 1.32, 12, 0.65]


if __name__ == "__main__":
    for phase in sys.argv[2:] or ("before", "after"):
        with tempfile.TemporaryDirectory() as tmp:
            render(
                Path(tmp),
                Path(sys.argv[1]).resolve(),
                family={"before": "apartments", "after": "brick"}[phase],
                shops=("brick",),
                docs=DOCS.parent / "brick" / phase,
                cameras=poses,
                viewer="apartments",
                draws=1,
            )
