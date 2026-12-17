"""Optional read-only remeasurement of archived gains. No writes to the survey."""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
from urllib.parse import urlencode

import numpy as np

import regional_adaptive_comparison as comparison
import regional_adaptive_resampling as retry
import regional_adaptive_views as views
import regional_archive
import regional_facades
import regional_mapillary as survey
from regional_world import digest, encoded, read, require


def sealed(path):
    data = read(path)
    revision = data.pop("revision")
    require(digest(encoded(data)) == revision, "Invalid archive revision")
    return dict(data, revision=revision)


def gains(paired, retries):
    """Pin each original anchor and all attempted views, including failed attempts."""
    require(retries["comparison"] == paired["revision"] and retries["schemaVersion"] in (1, 2)
            and retries["sectors"].keys() == paired["sectors"].keys(), "Mismatched retry archive")
    result = {}
    for sid, sector in paired["sectors"].items():
        selected = {}
        for wid, keys in retry.candidates(sector):
            trial = retries["sectors"][sid][wid]
            wall = sector["walls"][wid]
            anchor = {k for k,v in wall["views"].items() if v["adaptive"]}
            require(len(anchor) == 1 and trial["views"].keys() == keys, "Incomplete archived retry")
            require(("votes" in trial) == (retries["schemaVersion"] == 2), "Wrong retry evidence version")
            if trial["decision"] == "measured":
                selected[wid] = keys | anchor
        if selected:
            result[sid] = selected
    return result


def metadata(key, token):
    require(key.isascii() and key.isdigit(), "Invalid review image ID")
    item = survey.fetch(survey.GRAPH + key + "?" + urlencode({"fields": survey.FIELDS}), token)
    require(str(item["id"]) == key, "Review identity mismatch")
    return item


def remeasure(root, tiles, owners, sid, selected, sector, archived, token):
    _, _, scene, focus, _, _, terrain, blockers = views.sampling_context(root, tiles, owners, sid, set(selected))
    sampler = comparison.Comparison(focus)
    observations = defaultdict(list)
    keys = sorted(set().union(*selected.values()))
    require(len(keys) <= 48 and set(keys) <= sector["frames"].keys(), "Invalid review scope")
    with ThreadPoolExecutor(max_workers=3) as pool:
        images = list(pool.map(lambda k: metadata(k, token), keys))
    for result in survey.stream_images(images, token):
        require(not isinstance(result, str), "Archived photo unavailable")
        meta, image = result
        camera = views.camera_for(meta, image, terrain)
        require(np.isfinite(camera.c).all(), "Invalid review camera")
        for k, row in sampler.measure(meta, camera, image, scene, blockers).items():
            observations[k].append(row)
    require(sampler.frames.keys() == set(keys), "Missing review image")
    recovered = sampler.recover(observations, scene, blockers)
    results = {}
    for k, wid in focus.items():
        prior = sector["walls"][wid]["views"]
        row = recovered.get(wid)
        if (not row or row["views"] != archived[wid]["views"]
                or any(sampler.frames[key] != sector["frames"][key]
                       or sampler.views[k].get(key) != prior[key] for key in selected[wid])):
            results[wid] = "changedSupport"
        elif "votes" in archived[wid] and row["votes"] != archived[wid]["votes"]:
            results[wid] = "changedVotes"
        else:
            results[wid] = row["decision"]
    return results, recovered


def review_sector(root, tiles, owners, sid, selected, sector, archived, token):
    results, _ = remeasure(root, tiles, owners, sid, selected, sector, archived, token)
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("world", type=Path)
    args = parser.parse_args()
    token = os.environ.pop("MAPILLARY_ACCESS_TOKEN", None)
    require(token, "Missing Mapillary credential")
    paired = sealed(args.archive/"comparison.json")
    retries = sealed(args.archive/"resampling.json")
    index = sealed(args.archive/"index"/"index.json")
    require(index["revision"] == paired["index"], "Wrong review index")
    regional_archive.verify_world(args.world, index["worldRevision"])
    targets = gains(paired, retries)
    require(len(targets) <= 12, "Review one batch at a time")
    world = read(args.world/"world.json")
    tiles = {t["id"]: t for t in world["tiles"]}
    owners = regional_facades.owned(world, args.world)
    print("### Archived gains under current color gates")
    print("Archive schema", retries["schemaVersion"], "· Rechecked walls", sum(map(len, targets.values())))
    for sid, selected in sorted(targets.items()):
        results = review_sector(args.world, tiles, owners, sid, selected, paired["sectors"][sid],
                                retries["sectors"][sid], token)
        for wid, status in sorted(results.items()):
            print(f"- {sid} · {wid} · {status}")


if __name__ == "__main__":
    main()
