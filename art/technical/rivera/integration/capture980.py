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


# Preserve the original TA review cameras and dimensions by default.
HD_POSES = {
    "street": POSES["street"],
    "approach": POSES["approach"],
    # Inspect the sill from behind the boundary wall. Keep the street gate in place.
    "threshold": [-65.43, 141.04, 17.25, -68.46, 139.44, 16.86],
    "balconies": [-61, 145.85, 19, -68.46, 139.44, 23.6],
}


def run(folder, hd=False, play=False):
    poses = HD_POSES if hd else POSES
    if play:
        poses = {"play": POSES["street"]}
    width = 1920 if hd or play else 1600
    key = "front980" if play else "fitted"

    def views(page, resize, snap, set_hour):
        resize(width)
        results = {}
        for name, pose in poses.items():
            state = page.evaluate("a=>study.view(a)", pose)
            if (
                not state["webgpu"]
                or not state.get(key)
                or (state["width"], state["height"]) != (width, width * 9 // 16)
                or state["network"]["errors"]
                or state["network"]["pending"]
            ):
                raise RuntimeError(state)
            if play and (
                state.get("showcase")
                or state[key] != {
                    "sites": 1,
                    "materials": 1,
                    "residentTriangles": 2842,
                    "tiers": [1, 0, 0],
                    "triangles": 1584,
                    "batches": 1,
                }
            ):
                raise RuntimeError(("Unexpected Play frontage", state[key]))
            page.screenshot(path=folder / f"{name}.jpg", quality=95)
            results[name] = {
                "pose": pose,
                **{k: state[k] for k in ("width", "height", "webgpu", key)},
            }
            if hd or play:
                results[name]["network"] = state["network"]
                if "textures" in state:
                    results[name]["textures"] = state["textures"]
            print(name, results[name], flush=True)
        (folder / "views.json").write_text(json.dumps(results, indent=2) + "\n")

    if play:
        solano_capture.capture(folder, None, "block", views, "&front980=1")
    else:
        solano_capture.capture(folder, "coffee", "block", views, "&block=1")


def compare(folder, hd=False):
    poses = HD_POSES if hd else POSES
    size = (1920, 1080) if hd else (1600, 900)
    before, after = (
        json.loads((folder / phase / "views.json").read_text())
        for phase in ("before", "after")
    )
    for name, pose in poses.items():
        for sample in (before[name], after[name]):
            if (
                sample["pose"] != pose
                or (sample["width"], sample["height"]) != size
                or not sample["webgpu"]
                or (hd and (sample["network"]["errors"] or sample["network"]["pending"]))
            ):
                raise ValueError(f"Different camera or backend: {name}")
        if hd and before[name]["textures"] != after[name]["textures"]:
            raise ValueError(f"Different texture count: {name}")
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
    parser.add_argument("--hd", action="store_true", help="Compare four 1080p Showcase cameras")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--compare", action="store_true")
    mode.add_argument("--play", action="store_true", help="Check the isolated Play opt-in at 1080p")
    args = parser.parse_args()
    if args.compare:
        compare(args.folder, args.hd)
    else:
        if args.web:
            solano_capture.WEB = args.web.resolve()
        run(args.folder, args.hd, args.play)
