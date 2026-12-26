"""Load only sealed, additive photo evidence for a certified checkpoint."""
import argparse
from dataclasses import replace
import json
import logging
import os
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile

import regional_facades
import regional_fronts
import regional_mapillary
from regional_incremental import Generation
from regional_revisit import excluded_images
from regional_world import digest, encoded, read, require

# The last pre-history integration predates the compact evidence artifact.
PILOT = "109d9bbeccc862475bf6476864e7566f82bab9063c29b3f08e07ec82c4ebf048"
LEGACY = "351e14ee33b4218c395f47852dbb9bb9fb40aa3088d3f51a8d34263b6d077872"


def evidence(folder, certificate, baseline):
    manifest = read(folder/"integration.json")
    require(manifest["kind"] == "regional-integration" and manifest["certificate"] == certificate
            and manifest["worldRevision"] == baseline["worldRevision"]
            and digest(encoded({k: v for k, v in manifest.items() if k != "revision"})) == manifest["revision"],
            "Mismatched survey history")
    path = folder/"observations.json"
    require(digest(path.read_bytes()) == manifest["files"]["observations.json"], "Damaged observations")
    prior = read(path)
    walls = {w["wallId"]: w for w in prior["walls"]}
    require(len(walls) == len(prior["walls"]) and all(walls.get(w["wallId"]) == w for w in baseline["walls"])
            and excluded_images(baseline) <= excluded_images(prior), "Loss of prior evidence")
    return prior


def verify_replay(index, expected, checkpoint_recipe):
    """Accept a recipe change only when all rebuilt content matches the sealed history."""
    payload = {k: v for k, v in index.items() if k != "revision"}
    require(digest(encoded(payload)) == index["revision"], "Invalid rebuilt front index")
    if index["revision"] == expected:
        return
    # The geometry fingerprint includes the full PBR module, including unrelated
    # render helpers. Replay with today's code and compare every sector digest,
    # count, observation and job under the certified checkpoint's original label.
    previous = dict(payload, recipe=checkpoint_recipe)
    require(digest(encoded(previous)) == expected, "History index drift")
    logging.info("Verified identical front content across recipes %s -> %s",
                 checkpoint_recipe, index["recipe"])


def resume(seed, folder, certificate, work):
    if folder is None:
        return seed
    prior = evidence(folder, certificate, read(seed.observations))
    world = read(seed.world/"world.json")
    regional_mapillary.previous(prior, seed.revision, regional_facades.owned(world, seed.world))
    index, _ = regional_fronts.build(seed.world, seed.revision, work/"front-cache", work/"continued", prior,
                                     generation=Generation(work/"continued-cache", seed.reuse))
    verify_replay(index, read(folder/"integration.json")["indexRevision"], read(seed.index)["recipe"])
    logging.info("Continuing from %s with %d measured fronts", prior["revision"], index["totals"]["measuredTints"])
    return replace(seed, observations=folder/"observations.json", index=work/"continued/index.json")


def fetch(certificate, folder):
    require(re.fullmatch("[0-9a-f]{64}", certificate), "Invalid history certificate")
    api = ["gh", "api"]
    actions = "repos/" + os.environ["GITHUB_REPOSITORY"] + "/actions/"
    name = "regional-evidence-" + certificate
    records = json.loads(subprocess.check_output(api+[actions+"artifacts?name="+name+"&per_page=100"]))
    artifact = None
    for item in sorted(records["artifacts"], key=lambda a: a["id"], reverse=True):
        if item["expired"] or item["name"] != name:
            continue
        run = json.loads(subprocess.check_output(api+[actions+"runs/"+str(item["workflow_run"]["id"])]))
        if (run["event"] == "workflow_dispatch" and run["conclusion"] == "success"
                and run["path"] == ".github/workflows/regional-territorial-campaign.yml"):
            artifact = item["id"]
            break
    # An older restored survey must never supersede a newer successful quality pass.
    # Only accept restored evidence from the explicitly selected checkpoint run.
    source = os.environ.get("CHECKPOINT_RUN", "")
    if artifact is None and source.isdigit():
        name = "restored-evidence-" + certificate
        backup = json.loads(subprocess.check_output(api+[actions+"runs/"+source+"/artifacts?name="+name]))
        for item in backup["artifacts"]:
            if item["name"] != name or item["expired"]:
                continue
            run = json.loads(subprocess.check_output(api+[actions+"runs/"+source]))
            require(run["event"] == "workflow_dispatch" and run["conclusion"] == "success"
                    and run["path"] == ".github/workflows/regional-territorial-campaign.yml",
                    "Unverified restore run")
            artifact = item["id"]
            break
    legacy = artifact is None
    if legacy:
        require(not records["total_count"], "No successful retained history for this checkpoint")
        if certificate != PILOT:
            logging.info("First quality pass for this checkpoint")
            return
        artifact = 17734688213
    logging.info("Loading survey evidence from artifact %s", artifact)
    folder.mkdir(parents=True)
    with tempfile.TemporaryFile() as archive:
        subprocess.run(api+[actions+f"artifacts/{artifact}/zip"], stdout=archive, check=True)
        with zipfile.ZipFile(archive) as bundle:
            for path in ("integration.json", "observations.json"):
                require(bundle.getinfo(path).file_size <= 512*1024**2, "Oversized history")
                (folder/path).write_bytes(bundle.read(path))
    if legacy:
        require(read(folder/"integration.json")["revision"] == LEGACY, "Unexpected legacy integration")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("certificate")
    parser.add_argument("folder", type=Path)
    logging.basicConfig(level=logging.INFO)
    args = parser.parse_args()
    fetch(args.certificate, args.folder)
