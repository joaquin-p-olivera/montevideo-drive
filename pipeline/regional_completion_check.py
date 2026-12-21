"""Check detached estimates and compare held-out building tints to the existing palette."""
import argparse
from collections import Counter
from pathlib import Path

import regional_completion as completion
from regional_world import encoded, require


def benchmark(model):
    """Leave one entire building out. The target has one representative measured wall."""
    results = {}
    for variant in ("palette", "local"):
        error = hits = 0
        for target in model.samples:
            expected = target.sample["appearance"]
            estimate = completion.palette(target) if variant == "palette" else model.estimate(target, holdout=True)
            require(target.sample["wallId"] not in estimate["references"], "Holdout leakage")
            error += sum(abs(x-y) for x, y in zip(expected["tintSRGB"], estimate["tintSRGB"]))
            hits += expected["estimatedMaterial"] == estimate["material"]
        n = len(model.samples)
        results[variant] = dict(buildings=n, meanAbsoluteChannelError255=round(error*255/(3*n), 3) if n else None,
                                materialMatches=hits)
    return results


def check(folder, estimates):
    index, owners, tiles = completion.load(folder)
    layer = completion.manifest(estimates, index)
    model = completion.Neighborhood(owners.values())
    measured = {f["wallId"] for rows in tiles.values() for row in rows for f in row["fronts"] if "appearance" in f}
    counts = Counter()
    for sid, rows in tiles.items():
        values = completion.estimates_for(estimates, layer, dict(id=sid, buildings=rows))
        for row in rows:
            heights = completion.common_heights(row["fronts"])
            for front in row["fronts"]:
                wid = front["wallId"]
                if wid in measured:
                    continue
                item = values[wid]
                require(set(item["references"]) <= measured, "Unknown donor")
                length, height = completion.width(front), heights[wid]
                require(item["layout"] == completion.design(owners[row["id"]], length, height), "Invalid layout")
                for slot in completion.openings(item["layout"], length, height, True):
                    x, y, w, h = slot["rectM"]
                    require(0 <= x < x+w <= length and 0 <= y < y+h <= height, "Opening outside facade")
                counts[item["basis"]] += 1
    require(counts == layer["basis"] and len(measured) == layer["measured"]
            and sum(counts.values()) == layer["estimated"], "Completion counts changed")
    return dict(revision=layer["revision"], measured=len(measured), estimated=sum(counts.values()),
                basis=counts, holdout=benchmark(model))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--index", type=Path, required=True)
    parser.add_argument("--estimates", type=Path, required=True)
    args = parser.parse_args()
    print(encoded(check(args.index, args.estimates)).decode())
