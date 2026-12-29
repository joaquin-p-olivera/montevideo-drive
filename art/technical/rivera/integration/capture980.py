"""Capture the actual Solano block through the game's fixed-pose WebGPU test hook."""

import argparse
import json
import sys
from pathlib import Path

from .audit import ROOT

sys.path.insert(0, str(ROOT.parents[2] / "web/tools/babylon"))
import solano_capture

POSES = {
    "street": [-54.9, 146.9, 18.3, -68.46, 139.44, 22.0],
    "approach": [-64.1, 152.6, 17.5, -68.46, 139.44, 20.1],
    "entry": [-62.8, 142.2, 17.55, -68.46, 139.44, 17.85],
}


def run(folder):
    def views(page, resize, snap, set_hour):
        resize(1600)
        results = {}
        for name, pose in POSES.items():
            state = page.evaluate("a=>study.view(a)", pose)
            if (
                not state["webgpu"]
                or not state.get("fitted")
                or state["network"]["errors"]
                or state["network"]["pending"]
            ):
                raise RuntimeError(state)
            page.screenshot(path=folder / f"{name}.jpg", quality=95)
            results[name] = {
                "pose": pose,
                **{k: state[k] for k in ("width", "height", "webgpu", "fitted")},
            }
            print(name, results[name], flush=True)
        (folder / "views.json").write_text(json.dumps(results, indent=2) + "\n")

    solano_capture.capture(folder, "coffee", "block", views, "&block=1")


def compare(folder):
    before, after = (
        json.loads((folder / phase / "views.json").read_text())
        for phase in ("before", "after")
    )
    for name, pose in POSES.items():
        for sample in (before[name], after[name]):
            if (
                sample["pose"] != pose
                or (sample["width"], sample["height"]) != (1600, 900)
                or not sample["webgpu"]
            ):
                raise ValueError(f"Different camera or backend: {name}")
        old, new = before[name]["fitted"], after[name]["fitted"]
        for key in ("sites", "materials", "tiers", "batches"):
            if old[key] != new[key]:
                raise ValueError(f"Different block composition: {name} {key}")
        if (
            old["triangles"] - new["triangles"] != 636
            or old["residentTriangles"] - new["residentTriangles"] != 830
        ):
            raise ValueError(f"Unexpected triangle delta: {name}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument(
        "--web",
        type=Path,
        help="Use another built web directory for the control capture",
    )
    parser.add_argument("--compare", action="store_true")
    args = parser.parse_args()
    if args.compare:
        compare(args.folder)
    else:
        if args.web:
            solano_capture.WEB = args.web.resolve()
        run(args.folder)
