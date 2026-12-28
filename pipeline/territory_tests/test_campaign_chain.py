"""Exercise the continuous campaign controller without dispatching real work."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import regional_campaign_chain as chain
import regional_campaign_plan as planner
from regional_campaign_scale import URBAN_FIRST, check_milestone


def state(**kwargs):
    return dict(dict(operation="campaign", campaign_source="next", urban_target="550",
                     chain_retry="0", checkpoint_run="10", certificate="a"*64,
                     photo_limit="12", quality_owners="12"), **kwargs)


def jobs(build="skipped", quality="skipped", archive="skipped", cert="", verified="", complete=False):
    return dict(campaign=dict(result=build, outputs=dict(certificate=cert, complete=str(complete).lower())),
                quality=dict(result=quality), archive=dict(result=archive, outputs=dict(verified=verified)))


class UrbanChain(unittest.TestCase):
    def test_ten_milestones_with_partial_uploads_and_terminal_stop(self):
        request = state(operation="restore-backup", urban_target="500")
        receipt = jobs(archive="success", verified=request["certificate"])
        for total in range(500, 1000, 50):
            request = chain.successor(request, receipt, str(total))
            self.assertEqual(request, state(urban_target=str(total+50), checkpoint_run=str(total),
                                            certificate=receipt["archive"]["outputs"]["verified"]))
            for batch in (1, 2):
                partial = str(batch)*64
                request = chain.successor(request, jobs("success", cert=partial), str(total+batch))
                self.assertEqual(request["campaign_source"], "resume")
                self.assertEqual(request["certificate"], partial)
                self.assertEqual(request["checkpoint_run"], str(total+batch))
            full = f"{total+50:064x}"
            receipt = jobs("success", "success", "success", full, full, True)
        self.assertIsNone(chain.successor(request, receipt, "1000"))

    def test_retry_uses_only_durable_progress_and_never_resets_budget_on_resume(self):
        request = chain.successor(state(), jobs("failure"), "11")
        self.assertEqual(request, state(chain_retry="1"))
        request = chain.successor(request, jobs("failure", cert="b"*64), "12")
        self.assertEqual(request, state(campaign_source="resume", checkpoint_run="12",
                                        certificate="b"*64, chain_retry="2"))
        request = chain.successor(request, jobs("success", cert="c"*64), "13")
        with self.assertRaisesRegex(ValueError, "Retry limit"):
            chain.successor(request, jobs("failure"), "14")

    def test_quality_and_backup_retries_keep_distinct_sources(self):
        for result in (jobs("failure", cert="b"*64, complete=True),
                       jobs("success", "failure", cert="b"*64, complete=True)):
            request = chain.successor(state(), result, "11")
            self.assertEqual(request, state(operation="quality", chain_retry="1",
                                            checkpoint_run="11", certificate="b"*64))
            request = chain.successor(request, jobs(quality="success", archive="failure"), "12")
            self.assertEqual(request, state(operation="backup", chain_retry="2",
                                            checkpoint_run="12", certificate="b"*64))
            request = chain.successor(request, jobs(archive="success", verified="b"*64), "13")
            self.assertEqual(request, state(urban_target="600", checkpoint_run="13", certificate="b"*64))

    def test_retry_same_draft_and_restore_keys(self):
        for operation in ("backup", "restore-backup"):
            request = state(operation=operation)
            self.assertEqual(chain.successor(request, jobs(archive="failure"), "11"),
                             dict(request, chain_retry="1"))

    def test_never_advance_on_cancellation_wrong_certificate_or_skipped_checks(self):
        for event in (jobs("cancelled"), jobs(), jobs("success", cert="a"*64),
                      jobs("success", cert="b"*64, complete=True),
                      jobs("success", "success", "success", "b"*64, "c"*64, True)):
            with self.assertRaises(ValueError):
                chain.successor(state(), event, "11")
        for request in (state(checkpoint_run=""), state(certificate="bad"), state(urban_target=1050),
                        state(urban_target=501), state(chain_retry=-1), state(campaign_source="pilot-304")):
            with self.assertRaises(ValueError):
                chain.validate(request)

    def test_failed_initial_restore_cannot_launch_reconstruction(self):
        initial = state(operation="restore-backup", urban_target="500", campaign_source="pilot-304")
        request = chain.successor(initial, jobs(archive="failure"), "11")
        self.assertEqual(request, dict(initial, chain_retry="1"))
        request = chain.successor(request, jobs(archive="success", verified="a"*64), "12")
        self.assertEqual(request, state(checkpoint_run="12"))

    def test_restored_report_requires_actual_urban_coverage(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cert = "a"*64
            (root/"summary.json").write_text(json.dumps(dict(certificate=cert, complete=True, sectors=550)))
            (root/"checkpoint.json").write_text(json.dumps(dict(certificate=cert)))
            for remaining in (2671, 2672):
                data = dict(certificate=cert, certified=550, urban=dict(inventory=3221, remaining=remaining))
                (root/"capacity.json").write_text(json.dumps(data))
                if remaining == 2671:
                    chain.verify_backup(root, 550, cert)
                else:
                    with self.assertRaises(ValueError):
                        chain.verify_backup(root, 550, cert)

    def test_dispatch_on_main_only_and_never_on_rerun(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(chain.subprocess, "run") as dispatch:
            env = dict(CHAIN_INPUTS=json.dumps(state()), GITHUB_RUN_ID="11", GITHUB_RUN_ATTEMPT="1",
                       GITHUB_REF="refs/heads/main", JOBS=json.dumps(jobs("success", cert="b"*64)),
                       GITHUB_STEP_SUMMARY=str(Path(tmp)/"summary"))
            with patch.dict(chain.os.environ, env), patch.object(chain.sys, "argv", ["chain", "advance"]):
                chain.main()
                for invalid in (dict(GITHUB_RUN_ATTEMPT="2"), dict(GITHUB_REF="refs/heads/test")):
                    with patch.dict(chain.os.environ, invalid), self.assertRaises(ValueError):
                        chain.main()
            dispatch.assert_called_once()
            payload = json.loads(dispatch.call_args.kwargs["input"])
            self.assertEqual(payload, dict(ref="main", inputs=state(campaign_source="resume",
                             certificate="b"*64, checkpoint_run="11")))

    def test_strict_pool_excludes_bridges_for_selection_and_repair(self):
        rows = [dict(index=[i, 0], id=str(i), status="candidate" if i else "certified",
                     edgeSteps=i, zonesM2=dict(urban=int(i != 1))) for i in range(3)]
        request = dict(targetTotal=550, frontier=["1", "2"], selectionPolicy=URBAN_FIRST)
        with patch.object(planner.territory, "build", return_value=dict(tiles=rows)), \
                patch.object(planner.growth, "candidates", return_value={(i, 0): r for i, r in enumerate(rows)}):
            def pool(**extra):
                return planner.prospects(dict(request, **extra), dict(worldRevision="w"),
                                         {}, {}, {}, None, pinned=[{}])[-1]
            self.assertEqual(set(pool()), {(1, 0), (2, 0)})
            self.assertEqual(set(pool(urbanOnly=True)), {(2, 0)})
            rows[0]["zonesM2"]["urban"] = 0
            with self.assertRaises(ValueError):
                pool(urbanOnly=True)

    def test_resume_rejects_drift_or_legacy_mixed_plan(self):
        plan = dict(request=dict(targetTotal=550, urbanOnly=True, selectionPolicy=URBAN_FIRST, count=50),
                    urbanSelection=dict(baseline=500, urbanSectors=50, otherSectors=[]))
        check_milestone(plan, 550)
        with self.assertRaises(ValueError):
            check_milestone(plan, 600)
        plan["urbanSelection"]["otherSectors"].append("bridge")
        with self.assertRaises(ValueError):
            check_milestone(plan, 550)
