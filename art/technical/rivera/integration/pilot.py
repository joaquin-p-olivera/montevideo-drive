"""Stage the paired plaster fronts outside the repository, without a tenant sign."""

import json
import logging
import shutil
import sys
import tempfile
from pathlib import Path

from ..apartments.apartments import Building, add_normal
from ..displays.capture import render
from ..ktx2.subset import subset
from .audit import DOCS, ROOT, inspect, placements


class Front(Building):
    """Local 980 only. Match the surveyed composition in solano.js and docs/buceo/balcones."""

    def ground(self):
        box = self.block
        a = self.half
        box("stone", -a, a, 0, 2.78, -1.12, -0.96)
        self.panel("lobby", -0.95, 0.67, 0.06, 2.53, -0.94)
        box("cement", -1.02, 0.74, 0, 0.06, -0.95, 0.14)
        for x in (-a + 0.14, -1.02, 0.79, a - 0.14):
            box("white", x - 0.14, x + 0.14, 0, 2.78, -0.95, 1.29)
        for l, r in ((-a + 0.28, -1.16), (0.93, a - 0.28)):
            self.panel("open", l, r, 1.19, 2.76, -0.93)
            box("white", l, r, 0, 1.21, 0.94, 1.29)
            if not self.lod:
                box("stone", l, r, 1.2, 1.25, 0.9, 1.31)
        if self.lod < 2:
            for i in range(0, 16, 1 + self.lod):
                x = -4.27 + i * 0.204
                box("iron", x - 0.016, x + 0.016, 1.23, 2.76, 1.12, 1.19)
            for x in (-0.9, -0.14, 0.62):
                box("wood", x - 0.045, x + 0.045, 0.06, 2.58, -0.94, -0.8)
            box("wood", -0.95, 0.67, 2.3, 2.37, -0.94, -0.79)

    def level(self, i, remaining):
        # Author in the base kit's local coordinates. Keep its 12.16 m
        # nominal height and leave slope correction to the existing site.
        box = self.block
        a = self.half
        y = 2.76 + (i - 1) * 2.92
        box("white", -a, a, y, y + 0.235, -1.12, 1.34)
        box("stone", -a, a, y + 0.235, y + 2.92, -1.12, -0.93, front=self.lod == 2)
        for x in (-a + 0.14, -1.02, 0.79, a - 0.14):
            box("white", x - 0.14, x + 0.14, y + 0.235, y + 2.92, -0.93, 1.29)
        self.panel("iron", -0.88, 0.65, y + 0.235, y + 2.92, 1.18)
        step = (1, 2, 4)[self.lod]
        for j in range(0, 18, step):
            b = y + 0.26 + j * 0.147
            box(
                "cement",
                -0.88,
                0.65,
                b,
                b + 0.046 * step,
                1.19,
                1.48,
                front=self.lod > 0,
            )
        for left, l, r in ((True, -a + 0.28, -1.16), (False, 0.93, a - 0.28)):
            middle = (l + r) / 2
            enclosed = (left and i == 3) or (not left and i == 2)
            self.panel(
                "half" if i == 1 and left else "open", l, r, y + 0.24, y + 2.72, -0.91
            )
            box("screen", l, r, y + 0.29, y + 1.13, 1.18, 1.23, front=self.lod == 2)
            box("iron", l, r, y + 1.13, y + 1.18, 1.16, 1.29, front=self.lod == 2)
            if enclosed:
                box("screen", l, r, y + 1.18, y + 2.92, 1.18, 1.23, front=self.lod == 2)
            if self.lod < 2:
                box(
                    "cement",
                    middle - 0.022,
                    middle + 0.022,
                    y + 0.26,
                    y + (2.92 if enclosed else 1.13),
                    1.23,
                    1.27,
                )
                box("iron", l, r, y + 0.24, y + 0.29, 1.16, 1.28)
        if remaining == 1:
            box("white", -a, a, y + 2.92, 12.1, -1.12, 1.32)
            box("iron", -a, a, 12.1, 12.16, -1.12, 1.46)


CASES = (
    ("apartments", "front-plaster", Building, "apartments"),
    ("apartments", "front-980", Front, "shared"),
    ("residential", "front-980", Front, "residential"),
)


def prepare(source):
    (site,) = [s for s in placements()["sites"] if s["model"] == "front-plaster"]
    if (
        site["id"] != 980
        or site["family"] != "apartments"
        or abs(site["scale"][0] * 9.38 - 9.377) > 0.01
    ):
        raise ValueError("Review frontage anchor")
    models = []
    for family, name, cls, _ in CASES:
        folder = source / family
        folder.mkdir(exist_ok=True)
        for texture in ("paint.png", "surface.png", "normal.png"):
            shutil.copyfile(ROOT / family / texture, folder / texture)
        for lod in range(3):
            model = cls("plaster", lod, 9.38, 14, 4, frontage=True)
            model.output = folder
            stem = f"{name}-{lod}"
            model.save(stem)
            path = folder / f"{stem}.glb"
            add_normal(path)
            if (
                cls is Building
                and path.read_bytes() != (ROOT / family / path.name).read_bytes()
            ):
                raise ValueError("Published front changed")
            models.append(path.relative_to(source).as_posix())
    return {"site": site, "models": {name: inspect(source / name) for name in models}}


def poses(lod):
    if not lod:
        yield "entry", [0, 0, 5, 0.27, 1.58, 1.97, 0.81]
        yield "street", [0, 0, 16, 0.15, 1.6, 5.8, 0.9]


def stage(destination, modules=None):
    if destination.resolve().is_relative_to(ROOT.parents[2]):
        raise ValueError("Stage outside the repository")
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp)
        report = prepare(source)
        report["package"] = subset(source, destination, list(report["models"]))
        (destination / "pilot.json").write_text(json.dumps(report, indent=2) + "\n")
        if modules:
            for family, name, _, label in CASES:
                with tempfile.TemporaryDirectory() as work:
                    render(
                        Path(work),
                        modules,
                        source=source,
                        family=family,
                        shops=(name,),
                        docs=DOCS / label,
                        cameras=poses,
                        viewer="apartments",
                        draws=1,
                    )
        return report


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    logging.getLogger(__name__).info(
        "%s",
        stage(
            Path(sys.argv[1]),
            Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else None,
        ),
    )
