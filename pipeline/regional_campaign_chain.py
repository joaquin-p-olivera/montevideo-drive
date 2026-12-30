"""Advance one bounded urban campaign dispatch using only uploaded certificates."""
import json
import logging
import os
from pathlib import Path
import re
import subprocess
import sys

from regional_campaign_scale import URBAN_MILESTONES, URBAN_STEP
from regional_world import read, require

WORKFLOW = "regional-territorial-campaign.yml"
MAX_RETRIES = 2


def validate(inputs):
    target = int(str(inputs["urban_target"]))
    operation = inputs["operation"]
    require(target in URBAN_MILESTONES and 0 <= int(str(inputs["chain_retry"])) <= MAX_RETRIES,
            "Invalid milestone or retry counter")
    require(re.fullmatch("[1-9][0-9]*", inputs["checkpoint_run"])
            and re.fullmatch("[0-9a-f]{64}", inputs["certificate"]), "Invalid checkpoint key")
    require(operation == "restore-backup" or (target > 500 and operation in {"campaign", "quality", "backup"}),
            "Unsupported chain operation")
    if operation == "campaign":
        require(inputs["campaign_source"] in {"resume", "next"}, "Expected next or resume")
    return target


def verify_backup(folder, target, certificate):
    """Run after the archive job downloaded and inspected its own draft."""
    summary = read(folder/"summary.json")
    capacity = read(folder/"capacity.json")
    urban = capacity["urban"]
    require(summary["complete"] is True and summary["sectors"] == capacity["certified"] == target
            and urban["inventory"] - urban["remaining"] == target
            and summary["certificate"] == capacity["certificate"] == certificate
            and read(folder/"checkpoint.json")["certificate"] == certificate, "Wrong restored urban milestone")


def successor(inputs, jobs, run):
    """Return one dispatch, or stop. A failed job never counts as an archived milestone."""
    target = validate(inputs)
    campaign, quality, archive = (jobs[name] for name in ("campaign", "quality", "archive"))
    results = [job["result"] for job in (campaign, quality, archive)]
    require("cancelled" not in results, "Chain cancelled")
    state = dict(inputs)
    checkpoint = (campaign.get("outputs") or {}).get("certificate")
    if checkpoint:
        require(checkpoint != inputs["certificate"] and campaign["outputs"]["complete"] in {"true", "false"},
                "No new certified progress")
        state.update(checkpoint_run=run, certificate=checkpoint)
    elif inputs["operation"] == "campaign":
        require(campaign["result"] == "failure", "Missing campaign checkpoint")
    if archive["result"] == "success":
        require("failure" not in results and archive["outputs"]["verified"] == state["certificate"]
                and (not checkpoint or campaign["outputs"]["complete"] == "true"),
                "Missing verified backup")
        if target == URBAN_MILESTONES[-1]:
            return None
        state.update(operation="campaign", campaign_source="next", checkpoint_run=run,
                     urban_target=str(target + URBAN_STEP), chain_retry="0")
    elif archive["result"] == "failure":
        # A failed archive may already have uploaded parts. Keep its original key.
        if quality["result"] == "success":
            state.update(operation="backup", checkpoint_run=run)
    elif quality["result"] == "failure":
        state.update(operation="quality")
    elif checkpoint:
        if campaign["outputs"]["complete"] == "true":
            require(campaign["result"] == "failure", "Quality unexpectedly skipped")
            state.update(operation="quality")
        else:
            state.update(campaign_source="resume")
    else:
        require(campaign["result"] == "failure", "Missing campaign result")
    # The failed run supplies audit evidence only. Its ID cannot replace the
    # last certified package source, even when no new checkpoint was uploaded.
    if campaign["result"] == "failure" and (campaign.get("outputs") or {}).get("geometry") == "true":
        state["area"] = f"geometry-{run}"
    elif (checkpoint or archive["result"] == "success") and state.get("area", "").startswith("geometry-"):
        state["area"] = ""
    if "failure" in results:
        state["chain_retry"] = str(int(inputs["chain_retry"]) + 1)
        if int(state["chain_retry"]) > MAX_RETRIES:
            state["chain_retry"] = "0"
            raise ValueError(f"Retry limit reached. Inspect before a manual restart with {state}")
    validate(state)
    return state


def main():
    inputs = json.loads(os.environ["CHAIN_INPUTS"])
    target = validate(inputs)
    require(os.environ["GITHUB_REF"] == "refs/heads/main" and os.environ["GITHUB_RUN_ATTEMPT"] == "1",
            "Start a fresh dispatch on main to avoid duplicate continuations")
    mode = sys.argv[1]
    if mode == "verify":
        verify_backup(Path("data/verified"), target, os.environ["CERTIFICATE"])
    elif mode == "advance":
        result = successor(inputs, json.loads(os.environ["JOBS"]), os.environ["GITHUB_RUN_ID"])
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
            if result is None:
                print("## Finished 1,000 verified urban sectors", file=summary)
                return
            print(f"## Next dispatch\n\n```json\n{json.dumps(result, indent=2)}\n```", file=summary)
        # Never retry an ambiguous POST. It may already have queued a successor.
        payload = dict(ref="main", inputs={k: str(v) for k, v in result.items()})
        subprocess.run(["gh", "api", f"repos/{{owner}}/{{repo}}/actions/workflows/{WORKFLOW}/dispatches",
                        "--input", "-"], input=json.dumps(payload), text=True, check=True)
    else:
        require(mode == "validate", "Unknown chain operation")
    logging.info("Urban milestone %s · %s", target, mode)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
