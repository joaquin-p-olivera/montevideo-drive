"""Offline checks for the raw Actions archive and regional handoff."""

import json
import os
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

import test_catalog_cli as fixture
from regional_catalog_cli import main
from regional_world import encoded

ROOT = Path(__file__).resolve().parents[2]


class Wiring(unittest.TestCase):
    def test_rest_inputs_without_network(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            curl = root / "curl"
            curl.write_text("""#!/bin/bash
set -eu
while [[ $1 != --output ]]; do shift; done
case "$3" in
  https://api.github.com/repos/joaquin-p-olivera/montevideo-drive/actions/artifacts/77)
    printf '%s' "$MOCK_META" > "$2"; echo "$STATUS" ;;
  https://api.github.com/repos/joaquin-p-olivera/montevideo-drive/actions/artifacts/77/zip)
    printf ZIP > "$2"; echo 200 ;;
  *) exit 9 ;;
esac
""")
            curl.chmod(0o700)
            for i, (status, pin) in enumerate([("302", "a"), ("200", "b"), ("200", "a")]):
                folder = root / str(i)
                folder.mkdir()
                env = dict(
                    PATH=tmp + os.pathsep + os.environ["PATH"],
                    RUNNER_TEMP=str(folder),
                    GH_TOKEN="fixture",
                    GITHUB_REPOSITORY=fixture.CONTEXT["repository"],
                    INDEX_ARTIFACT_ID="77",
                    INDEX_ARCHIVE_SHA256="a" * 64,
                    STATUS=status,
                    MOCK_META=json.dumps(dict(id=77, expired=False, size_in_bytes=3,
                                              digest="sha256:" + pin * 64)),
                )
                result = subprocess.run(
                    ["bash", ROOT / "pipeline/regional_index_fetch.sh"], env=env, capture_output=True
                )
                self.assertEqual(result.returncode == 0, i == 2)
                self.assertEqual((folder / "municipal-input/index.zip").exists(), i == 2)

    def test_one_acquisition_and_no_stale_handoff(self):
        t = fixture.CatalogCLI()
        self.addCleanup(t.doCleanups)
        t.setUp()
        t.capture()
        t.env["RUNNER_TEMP"] = str(t.results.parent)
        stage = Mock(return_value={"receiptsSHA256": "c" * 64})
        with patch("regional_batch_laz.stage", stage):
            for region in fixture.cli.pf.REGIONS:
                t.consume(region)
                folder = t.results / region
                catalog = t.bundle.parent / f"{region}.catalog"
                catalog.rename(folder / "catalog.json")
                area = folder / "area.json"
                report = json.loads(area.read_bytes())
                area.unlink()
                t.env["ADMITTED_PLAN_SHA256"] = report["admittedPlanSHA256"]
                records = folder / "receipts.json"
                stage.return_value = {"receiptsSHA256": report["receiptsSHA256"],
                                      "sourceReceipts": json.loads(records.read_bytes())}
                records.unlink()
                tmp = t.bundle.parent / ("runner-" + region)
                tmp.mkdir()
                t.env["RUNNER_TEMP"] = str(tmp)
                argv = ["stage", str(folder), region, str(t.results.parent / "area")]
                key = "admission_" + region.replace("-", "_")
                proof = t.needs["build-region"]["outputs"][key]
                t.env["ADMISSION_SHA256"] = "d" * 64
                with self.assertRaisesRegex(ValueError, "Admission mismatch"):
                    main(argv)
                t.env["ADMISSION_SHA256"] = proof
                for filename in ("region-plan.json", "catalog.json"):
                    path = folder / filename
                    raw = path.read_bytes()
                    path.write_bytes(raw + b" ")
                    with self.assertRaisesRegex(ValueError, "Changed admitted"):
                        main(argv)
                    path.write_bytes(raw)
                main(argv)
                self.assertEqual(encoded(stage.call_args.args[0]), (folder / "region-plan.json").read_bytes())
                self.assertEqual(encoded(stage.call_args.args[1]), (folder / "catalog.json").read_bytes())
                self.assertEqual(stage.call_args.kwargs["admitted_plan_sha256"], report["admittedPlanSHA256"])
                self.assertIn("receipts_sha256=" + report["receiptsSHA256"], t.output.read_text())
                area.write_bytes(encoded(report))
                (folder / "catalog.json").rename(catalog)
            t.check()
            self.assertEqual((t.read.call_count, stage.call_count), (4, 3))
