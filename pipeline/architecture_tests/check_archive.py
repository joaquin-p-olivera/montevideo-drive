"""Exercise the real archive path without network, credentials or invented observations."""
import logging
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

    # Keep the recorded job tied to its original queue. A later campaign may reuse
    # the number 653 for an entirely different set of walls.
    receipt = read(Path(__file__).resolve().parents[1]/"reference/architecture_observations_653.json")
    if receipt["queueRevision"] != queue["revision"]:
        logging.warning("Skipping Centro replay for another queue revision")
        return
    with TemporaryDirectory() as tmp:
        replay = preview.build(root/"world", index, root/"neighborhoods.json", root/"completion",
                               queue, receipt, Path(tmp)/"replay")
        require(replay["detailActions"] == {"window-repositioned": 1}, "Unexpected Centro edits")
        tile, = replay["tiles"]
        changes = [(w["wallId"], o) for w in tile["walls"] for o in w["openings"]
                   if o.get("nearPlacement") == "ai-candidate"]
        require(len(changes) == 1 and changes[0][0] == "38f0e5d07700436a955afe5f"
                and changes[0][1]["nearRectM"] == [1.692, 7.841, 1.754, 1.921],
                "Wrong Centro opening")
        logging.info("Centro batch 653 replay passed: %s", tile["lods"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    check(Path(sys.argv[1]))
