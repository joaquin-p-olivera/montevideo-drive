"""Estimate grid expansion cost at the measured 400-sector cadence, without claiming coverage."""
from collections import Counter
import math

from regional_campaign import seal
from regional_world import digest, encoded, require

# Actions job durations and compressed artifact sizes for the stage 11.20 campaign.
REFERENCE = dict(run=51916432638, sectors=400, added=46, batches=4, campaignSeconds=4578,
                 qualitySeconds=1408, checkpointBytes=687926803, integrationBytes=1945003702,
                 firstPassFrames=353, followUpFrames=144, workers=2, rooferJobsPerWorker=2)


def scenario(tiles, current, batch_size, batches):
    todo = [tile for tile in tiles if tile["status"] != "certified"]
    ref = REFERENCE
    step = batches*batch_size
    snapshot_owners = [current+min(n+step, len(todo)) for n in range(0, len(todo), step)]
    builds = math.ceil(len(todo)/batch_size)
    total = current+len(todo)
    # Hold campaign cost per batch fixed. Stress the full-world integration separately.
    seconds = builds*ref["campaignSeconds"]/ref["batches"]
    quality = ref["qualitySeconds"]
    seconds_fixed = seconds+len(snapshot_owners)*quality
    seconds_scaled = seconds+sum(n/ref["sectors"]*quality for n in snapshot_owners)
    pending = Counter(t["status"] for t in todo)
    reachable = sum(t["status"] in ("survey", "candidate") and t["edgeSteps"] is not None for t in todo)
    return dict(inventory=len(tiles), remaining=len(todo), reachableForSurvey=reachable,
                needsReview=len(todo)-reachable, pending=pending,
                lidarSheets=len({sid for t in todo for sid in t["sourceSheets"]}),
                batches=builds, campaigns=len(snapshot_owners),
                fixedRateRunnerHours=round(seconds_fixed/3600, 1),
                scaledIntegrationRunnerHours=round(seconds_scaled/3600, 1),
                framesAtObservedRate=math.ceil(len(todo)*(ref["firstPassFrames"]+ref["followUpFrames"])/ref["added"]),
                finalCheckpointBytes=round(ref["checkpointBytes"]*total/ref["sectors"]),
                retainedCheckpointBytes=round(ref["checkpointBytes"]*sum(snapshot_owners)/ref["sectors"]),
                finalIntegrationBytes=round(ref["integrationBytes"]*total/ref["sectors"]))


def forecast(territory, receipt):
    require(territory["kind"] == "regional-territory" and territory["schemaVersion"] == 1
            and digest(encoded({k: v for k, v in territory.items() if k != "revision"})) == territory["revision"]
            and territory["worldRevision"] == receipt["worldRevision"], "Mismatched territorial forecast")
    rows = territory["tiles"]
    proof = receipt["history"][-1]["verification"]
    current = sum(t["status"] == "certified" for t in rows)
    require(len({t["id"] for t in rows}) == len(rows) and current == proof["totalTiles"] > 0,
            "Invalid baseline for forecast")
    batch_size, batches = 12, REFERENCE["batches"]
    urban = [t for t in rows if t["zonesM2"].get("urban", 0) > 0]
    return seal(dict(kind="regional-capacity-forecast", schemaVersion=1, planningOnly=True,
                     certificate=receipt["revision"], territory=territory["revision"], certified=current,
                     assumptions=dict(reference=REFERENCE, batchSize=batch_size, batchesPerCampaign=batches),
                     urban=scenario(urban, current, batch_size, batches),
                     department=scenario(rows, current, batch_size, batches),
                     latestRoutePeakBytes=proof["browserRoute"]["residentAndReservedBytes"]["maximum"]))
