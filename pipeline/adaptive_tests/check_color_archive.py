"""Read-only sensitivity check for archived triples. No photos or simulated receipts are saved."""
from collections import Counter
import json
from pathlib import Path
import sys

import regional_adaptive_recovery as recovery
from regional_pbr_context import verify
from regional_world import read


def shifted(row):
    # Shift red while holding the sampler's luminance constant.
    r,g,b = row["chroma"]
    return dict(row, chroma=[r+.16, g-.16*.2126/.7152, b])


def compare(data):
    verify(data, "regional-wall-observations")
    walls = {w["wallId"]:w for w in data["walls"]}
    outcomes = {case:Counter() for case in ("archived", "weakExtraView", "shiftAllViews")}
    for wid, rows in recovery.validated_checks(data).items():
        newest = max(rows, key=lambda row:row["captured_at"])
        extra = dict(shifted(newest), id="synthetic", samples=8,
                     xy=[max(r["xy"][0] for r in rows)+3., 0.])
        for case, group in (("archived", rows), ("weakExtraView", rows+[extra]),
                            ("shiftAllViews", [shifted(r) for r in rows])):
            reason, _ = recovery.assess(walls[wid], group)
            outcomes[case][reason] += 1
    return outcomes


if __name__ == "__main__":
    print(json.dumps(compare(read(Path(sys.argv[1]))), sort_keys=True))
