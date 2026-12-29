# Continuous urban expansion · stage 11.24

The opt-in chain extends the [500-sector campaign](https://github.com/joaquin-p-olivera/montevideo-drive/issues/491) to **1,000 connected urban sectors**. Each sector must intersect a positive area of municipal urban land. Mixed cells count once. The existing [manual campaigns](regional-scale.md) keep their original selection and retry behavior with `urban_target=0` (the default).

## Start once on main

After merge, check that no other urban chain is active or pending. The following dispatch restores the unpublished 500-sector draft even if the original Actions artifacts expired. It authorizes all ten milestones, including photography and integration. The workflow needs Actions write access for the continuation job, release access for the archive job and the existing Mapillary secret for these photo budgets.

```sh
gh workflow run regional-territorial-campaign.yml --ref main \
  -f operation=restore-backup -f urban_target=500 \
  -f checkpoint_run=52217891042 \
  -f certificate=432c6a6d80205d78a061d6be80c1ec121e5411db2d9da821680b85dab5bb28a0 \
  -f batch_size=12 -f photo_limit=12 -f quality_owners=12
```

Follow runs named **Urban** in [Actions](https://github.com/joaquin-p-olivera/montevideo-drive/actions/workflows/regional-territorial-campaign.yml). A run title names the current goal. Read the certified count in the campaign summary and the restored count in `verified-backup-report` for actual progress. The next dispatch inputs appear in the advance job summary. A failed run can have a queued recovery run.

## What advances the chain

1. Restore the archive and verify the certificate, connectivity and urban count against the restored municipal inventory. The chain advances in increments of 50 from 500 through 1,000.
2. Use the verified checkpoint and accumulated survey. A new plan filters out nonurban candidates before selecting blocks or repairing conflicts. A mixed or insufficient baseline, missing survey history or unreachable urban layout stops progress. Existing geometry, photography and Chromium checks remain mandatory.
3. Build at most two batches per dispatch. Chain mode supplies the target and batch limit in place of `area`, `count` and `max_batches`. Upload the latest certified checkpoint even after a later batch fails. Partial uploads expire after seven days. On a clean partial stop, resume the sealed plan with the uploaded certificate.
4. At each completed milestone run integration, upload the evidence, create the unpublished multipart backup, download it and verify the restored result. Only then queue the next milestone. A verified 1,000-sector archive ends the chain. Outputs remain for inspection by PE and GE. Play is unchanged.

## Failure handling and recovery

| Last durable result | Automatic action |
| --- | --- |
| No new checkpoint upload | Retry the previous input. Work confined to a lost runner may repeat. |
| Partial certificate uploaded | Resume its remaining batches, preserving the certified prefix. |
| Complete checkpoint, failed integration | Run quality against the checkpoint and retain a copy for independent backup recovery. |
| Integration succeeded, archive failed | Retry backup with the original source run and certificate. Reuse uploaded parts and verify the restored copy before advancing. |
| Failed initial restore | Repeat the same restore key. |

Two retries are shared across each milestone. Partial progress preserves the counter. Only a verified milestone resets it. A manual cancellation, a missing or inconsistent result, an invalid dispatch or exhausted retries stops continuation. The workflow serializes chain runs. Avoid duplicate starts, which can replace pending work in the Actions queue.

To pause, cancel the active run and any already queued continuation. Do not use **Re-run jobs** for a chain. To recover, inspect the failing job and any later dispatch first. After resolving the cause, use a fresh dispatch on main with the last valid inputs and `chain_retry=0`. For a partial checkpoint choose `campaign`, `resume`, its run ID and certificate and the original milestone target. If artifacts expired, use the start command with the last verified draft's source key, certificate and **restored** count. This may repeat unarchived batches. A dispatch request with an ambiguous network response is never automatically repeated. Check Actions before resubmitting the recorded inputs.

## Recovering municipal LiDAR downloads

The [first 800-sector attempt](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/52486749462)
and both retries stopped before geometry generation. All six LAZ requests
failed each time. Inspect `sourceErrors` in the `territorial-campaign-plan`
artifact under `diagnostics/batch-NNN/result.json` to distinguish a transport
outage from a failed package or seam audit.

Each territorial build deduplicates sheets and transfers at most two at once.
A transient disconnect, socket timeout, short HTTP body, temporary DNS error
or retryable HTTP status schedules only the affected sheets after 30, 120,
600 and 1,800 seconds. Socket idle timeout is 60 seconds. The backoff budget
is per staging operation. All attempts share the same cache lock. Completed
files and their checksums stay available in the current reconstruction
workspace. A new runner starts with the certified checkpoint and may need to
download the raw sheets again.

Invalid LAS headers, missing URLs and local storage errors do not trigger
transport retries. Remaining source errors stop the batch before geometric
repair. The last certificate remains authoritative. The two outer workflow
retries and all milestone quality and restore checks remain unchanged.

## Validation scope

The local controller tests simulate successful and failed runs. The 500-sector report and municipal survey support a first plan of 50 urban additions in batches of 12, 12, 12, 12 and 2. A fresh production survey may change the selection. Planning does not certify those additions or establish runner capacity at 1,000.
