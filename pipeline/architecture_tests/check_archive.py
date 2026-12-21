"""Exercise the real archive path without network, credentials or invented observations."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

import regional_architecture_preview as preview
import regional_architecture_survey as survey
from regional_world import read, require


def check(root):
    index = root/"seed/index"
    queue = read(root/"queue.json")
    owners = set()
    for job in queue["jobs"]:
        require(1 <= len(job["walls"]) <= survey.BATCH and 2 <= job["frames"] <= 3*survey.BATCH,
                "Unexpected batch size")
        for row in job["walls"]:
            require(row["wallId"] not in owners, "Repeated target")
            owners.add(row["wallId"])
    require(len(owners) == queue["counts"]["eligible"], "Incorrect eligible count")
    if not owners:
        return
    with patch.object(survey, "frames", return_value=iter(())), TemporaryDirectory() as tmp:
        result = survey.run(root/"world", index, queue, 1, None, None, None)
        require(all(w["status"] == "insufficient-views" for w in result["walls"].values()), "Unexpected vote")
        sample = preview.build(root/"world", index, root/"neighborhoods.json", root/"completion",
                               queue, result, Path(tmp)/"empty")
        require(all(d["action"] == "keep" for d in sample["familyReview"].values()), "Changed unobserved facade")


if __name__ == "__main__":
    check(Path(sys.argv[1]))
