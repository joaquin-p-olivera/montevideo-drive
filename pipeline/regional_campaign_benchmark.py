"""Measure Chromium sweeps without publishing a new expansion certificate."""
from pathlib import Path
import sys
import time

from regional_campaign import atomic
from regional_campaign_delivery import sweep
from regional_campaign_traversal import Traversal
from regional_expansion_campaign import restore
from regional_expansion_check import BUDGET
from regional_world import read, require


def measure(root, certificate):
    seed, _, receipt = restore(root/"checkpoint", root/"city", certificate)
    world = read(seed.world/"world.json")
    cache = Traversal()
    last = set(receipt["history"][-1]["added"])
    added = {tuple(t["index"]) for t in world["tiles"] if t["id"] in last}
    measurements = {}

    def check(report):
        route = [s for k, s in report.items() if k.startswith("route-")]
        require(len({s["owner"] for s in route}) >= 10 and not report["outside"]["residentAndReservedBytes"]
                and all(s["residentAndReservedBytes"] <= BUDGET and not s["errors"] and not s["pending"]
                        for s in route), "Incomplete browser route")
        return dict(routeSamples=len(route))

    for label in ("full", "replay"):
        started = time.monotonic()
        result = sweep(seed.world, seed.revision, world, cache, check)
        result["seconds"] = round(time.monotonic()-started, 3)
        measurements[label] = result
        current = {k: (sorted(v["visibleBuildingIds"]), v["residentAndReservedBytes"], v["triangles"])
                   for k, v in cache.samples.items()}
        if label == "full":
            reference = current
            # Hold out the last group and every spatial or building dependent.
            for tile in world["tiles"]:
                x, y = tile["index"]
                if any(abs(x-a) <= 1 and abs(y-b) <= 1 for a, b in added) or any(
                        d["tile"] in last for d in tile["buildingDependencies"]):
                    cache.keys.pop(tile["id"])
        else:
            require(current == reference and result["routeSamples"] == measurements["full"]["routeSamples"]
                    and last.isdisjoint(result["browserCoverage"]["reused"]), "Replay differs")
    atomic(root/"browser.json", dict(certificate=certificate, last=sorted(last), **measurements))


if __name__ == "__main__":
    measure(Path("data").resolve(), sys.argv[1])
