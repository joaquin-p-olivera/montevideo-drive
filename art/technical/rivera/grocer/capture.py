"""Compare the two grocers using a single camera matrix and lighting rig."""

import sys
import tempfile
from pathlib import Path

from ..displays.capture import DOCS, render


def poses(lod):
    if lod == 0:
        yield "front", [0, 0, 3.65, 0.08, 1.56, 1.73, 1.02]
        yield "produce", [0.52, -0.20, 2.25, -0.13, 1.50, 1.37, 0.85]
        yield "door", [-1.20, -0.28, 2.9, -0.48, 1.54, 1.41, 0.96]
    elif lod == 1:
        yield "drive", [0, 0, 15, 0.52, 1.31, 1.58, 0.348]
    else:
        yield "far", [0, 0, 40, 0, 1.4, 1.7, 0.239]


if __name__ == "__main__":
    for phase in sys.argv[2:] or ("before", "after"):
        with tempfile.TemporaryDirectory() as tmp:
            render(
                Path(tmp),
                Path(sys.argv[1]).resolve(),
                family={"before": "displays", "after": "grocer"}[phase],
                shops=["market"],
                docs=DOCS.parent / "grocer" / phase,
                cameras=poses,
            )
