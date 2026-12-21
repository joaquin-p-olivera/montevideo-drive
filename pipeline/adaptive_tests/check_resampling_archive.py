"""Count borderline targets from sealed paired diagnostics. Archived pixels are unavailable."""
from collections import Counter
from pathlib import Path
import sys

import regional_adaptive_partners as partners
import regional_adaptive_resampling as retry
import regional_adaptive_review as review
from regional_world import require


def audit(path):
    data = review.sealed(path)
    require(data["schemaVersion"] == 1, "Invalid comparison archive")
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
    archive = path.with_name("resampling.json")
    if archive.exists():
        saved = review.sealed(archive)
        selected = review.gains(data, saved)
        for sid, sector in data["sectors"].items():
            targets = partners.eligible(sector, saved["sectors"][sid])
            counts["singleViewsAfterRetry"] += len(targets)
            counts["sectorsWithSingleViews"] += bool(targets)
        counts["archivedGains"] = sum(map(len, selected.values()))
        counts["reviewImages"] = sum(len(set.union(*group.values())) for group in selected.values())
    return dict(counts, images=len(images))


if __name__ == "__main__":
    print("Archived retry eligibility (no new observations)", audit(Path(sys.argv[1])))
