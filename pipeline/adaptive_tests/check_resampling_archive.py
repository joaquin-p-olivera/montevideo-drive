"""Count borderline targets from sealed paired diagnostics. Archived pixels are unavailable."""
from collections import Counter
from pathlib import Path
import sys

import regional_adaptive_resampling as retry
from regional_world import digest, encoded, read, require


def audit(path):
    data = read(path)
    revision = data.pop("revision")
    require(revision == digest(encoded(data)) and data["schemaVersion"] == 1, "Invalid comparison archive")
    counts = Counter()
    images = set()
    for sector in data["sectors"].values():
        for wid, keys in retry.candidates(sector):
            row = sector["walls"][wid]
            counts["walls"] += 1
            counts["views"] += len(keys)
            counts["priorityWalls"] += int(row["priority"])
            counts[row["group"]] += 1
            counts["legacyOnlyWalls"] += int(row["legacy"] in ("measured","confirmed")
                                            and row["adaptive"] not in ("measured","confirmed"))
            images.update(keys)
        counts["borderline"] += sum(retry.borderline(v["sites"]) for wall in sector["walls"].values()
                                    for v in wall["views"].values())
    return dict(counts, images=len(images))


if __name__ == "__main__":
    print("Archived retry eligibility (no new observations)", audit(Path(sys.argv[1])))
