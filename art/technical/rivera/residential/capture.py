"""Render each isolated apartment profile twice with a fixed camera matrix."""

import sys
import tempfile
from functools import partial
from pathlib import Path

from ..displays.capture import DOCS, render


def poses(style, lod):
    tower = style == "terrace"
    height = 35.52 if tower else 12.16
    if not lod:
        yield "street", [0, 0, 44 if tower else 16, 0.26, 1.6, height * 0.46, 0.9]
        yield "drive", [0, 0, 20 if tower else 12, -0.84, 1.32, 4.6, 0.85]
        yield "entry", [0, 0, 6 if tower else 5, 0.26, 1.58, 1.97, 0.81]
        yield (
            "balcony",
            [-5.7 if tower else 1.6, 0, 10 if tower else 7, -0.21, 1.65, 6.35, 0.68],
        )
    else:
        distance = (55 if tower else 32) if lod == 1 else (95 if tower else 65)
        yield f"lod{lod}", [0, 0, distance, 0.16, 1.32, height * 0.47, 0.72]


if __name__ == "__main__":
    for phase in sys.argv[2:] or ("before", "after"):
        for style in ("plaster", "terrace"):
            with tempfile.TemporaryDirectory() as folder:
                render(
                    Path(folder),
                    Path(sys.argv[1]).resolve(),
                    family={"before": "apartments", "after": "residential"}[phase],
                    shops=(style,),
                    docs=DOCS.parent / "residential" / style / phase,
                    cameras=partial(poses, style),
                    viewer="apartments",
                    draws=1,
                )
