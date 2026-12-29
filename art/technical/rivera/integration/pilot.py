"""Stage the paired plaster fronts outside the repository, without a tenant sign."""

import json
import logging
import shutil
import sys
import tempfile
from pathlib import Path

from ..apartments.apartments import Building, add_normal
from ..apartments.returns import Front
from ..displays.capture import render
from ..finishes.audit import decode
from ..ktx2.subset import subset
from .audit import DOCS, ROOT, inspect, placements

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
            # B ships under the stable game path used by the contact mask.
            if cls is Front:
                live = ROOT / "apartments" / f"front-plaster-{lod}.glb"
                doc, blob = decode(path.read_bytes())
                doc["nodes"][0]["name"] = live.stem
                if (doc, blob) != decode(live.read_bytes()):
                    raise ValueError("Published 980 differs from the approved pilot")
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
