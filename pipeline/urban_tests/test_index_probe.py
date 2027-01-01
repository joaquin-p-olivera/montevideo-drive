"""Synthetic index probe with exact CLI outputs. No live acquisition."""
import json
import unittest
from datetime import timedelta
from unittest.mock import patch

import test_catalog_cli as fixture


class IndexProbe(unittest.TestCase):
    def setUp(self):
        t = self.t = fixture.CatalogCLI()
        self.addCleanup(t.doCleanups)
        t.setUp()
        t.env["GITHUB_REF"] = "refs/heads/review/dot-preflight-only-bbf088ef"
        t.capture()
        self.outputs = {}
        producer = t.needs["municipal-index"]["outputs"]
        self.jobs = {
            "probe-index": {"result": "success", "outputs": {
                key: producer[key] for key in ("archive_sha256", "artifact_id", "manifest_sha256")
            }},
            "probe-admit": {"result": "success", "outputs": self.outputs},
        }

    def admit(self, region):
        t = self.t
        t.output.write_text("")
        fixture.cli.main(["probe-admit", *t.args, region, str(t.results / region)])
        out = dict(line.split("=", 1) for line in t.output.read_text().splitlines())
        key = region.replace("-", "_")
        self.outputs["admission_" + key] = out["admission_" + key]
        self.outputs["plan_" + key] = out["plan_sha256"]
        self.outputs["stamp_" + key] = out["admitted_at"]

    def audit(self):
        self.t.env["PROBE_NEEDS"] = json.dumps(self.jobs)
        fixture.cli.main(["probe-audit", *self.t.args])

    def test_real_outputs_and_replay(self):
        t = self.t
        for minute, region in enumerate(fixture.cli.pf.REGIONS, 1):
            t.clock.now.return_value = fixture.NOW + timedelta(minutes=minute)
            self.admit(region)
        self.assertEqual(len(self.outputs), 9)
        self.audit()
        self.assertEqual(t.read.call_count, 4)
        for key, value in (
            ("plan_centro", self.outputs["plan_buceo"]),
            ("stamp_buceo", self.outputs["stamp_centro"]),
            ("admission_buceo", self.outputs["admission_centro_east"]),
            ("unexpected", "extra"),
        ):
            with self.subTest(key=key), patch.dict(self.outputs, {key: value}), self.assertRaises(ValueError):
                self.audit()
        with patch.dict(self.jobs["probe-index"]["outputs"], artifact_id="78"), self.assertRaises(ValueError):
            self.audit()
        with patch.dict(self.jobs["probe-admit"], result="skipped"), self.assertRaises(ValueError):
            self.audit()
        with patch.dict(t.env, GITHUB_RUN_ATTEMPT="2"), self.assertRaises(ValueError):
            self.audit()
        with patch.dict(t.env, GITHUB_REF="refs/heads/main"), self.assertRaises(ValueError):
            self.audit()
        self.outputs.pop("admission_centro")
        with self.assertRaises(ValueError):
            self.audit()

    def test_expired_admission(self):
        self.t.clock.now.return_value = fixture.NOW + timedelta(minutes=30, microseconds=1)
        with self.assertRaises(ValueError):
            self.admit("buceo")
        self.assertFalse(list(self.t.results.iterdir()))
