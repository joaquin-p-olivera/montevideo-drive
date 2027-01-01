"""Invoke the same CLI parser as Actions, using synthetic WFS responses only."""

import json
import os
import unittest
from datetime import datetime, timedelta
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request
from zipfile import ZipFile

import regional_catalog_cli as cli
from regional_world import encoded
from test_catalog_preflight import CONTEXT, NOW, pages


class CatalogCLI(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        self.bundle = root / "index"
        self.results = root / "results"
        self.results.mkdir()
        self.output = root / "outputs"
        self.output.touch()
        self.metadata = root / "github.json"
        self.archive = root / "index.zip"
        self.args = [str(self.archive), str(self.metadata)]
        self.env = self.enterContext(
            patch.dict(
                os.environ,
                {
                    "GITHUB_ACTIONS": "true",
                    "GITHUB_EVENT_NAME": "workflow_dispatch",
                    "GITHUB_REPOSITORY": CONTEXT["repository"],
                    "GITHUB_RUN_ID": "31",
                    "GITHUB_RUN_ATTEMPT": "1",
                    "GITHUB_REPOSITORY_ID": "123",
                    "GITHUB_SHA": CONTEXT["sha"],
                    "GITHUB_OUTPUT": str(self.output),
                },
            )
        )
        for target in (
            "socket.getaddrinfo",
            "socket.socket.connect",
            "lidar_catalog.urlopen",
            "lidar_catalog.download",
            "lidar_catalog.stage",
            "lidar_catalog.plausible_laz",
        ):
            self.enterContext(
                patch(target, side_effect=AssertionError("Network forbidden"))
            )
        self.enterContext(
            patch.object(cli.subprocess, "check_output", return_value=CONTEXT["sha"])
        )
        self.clock = self.enterContext(patch.object(cli.pf, "datetime", wraps=datetime))
        self.clock.now.return_value = NOW
        self.data = pages()
        self.opener = self.enterContext(patch.object(cli, "build_opener"))
        self.read = self.opener.return_value.open
        self.read.side_effect = self.response

    def response(self, url, timeout):
        self.assertEqual(timeout, 18)
        raw = encoded(self.data[url])
        response = BytesIO(raw)
        response.status = 200
        response.geturl = lambda: url
        response.headers = {"Content-Length": str(len(raw))}
        return response

    def capture(self):
        cli.main(["capture", str(self.bundle)])
        self.assertEqual([c.args[0] for c in self.read.call_args_list], list(self.data))
        out = dict(line.split("=", 1) for line in self.output.read_text().splitlines())
        with ZipFile(self.archive, "w") as archive:
            for item in self.bundle.iterdir():
                archive.write(item, item.name)
        self.meta = {
            "digest": "sha256:" + cli.digest(self.archive.read_bytes()),
            "size_in_bytes": self.archive.stat().st_size,
            "id": 77,
            "name": out["artifact_name"],
            "expired": False,
            "workflow_run": {
                "id": 31,
                "repository_id": 123,
                "head_sha": CONTEXT["sha"],
            },
        }
        self.metadata.write_bytes(encoded(self.meta))
        out["archive_sha256"] = self.meta["digest"].removeprefix("sha256:")
        self.env.update(INDEX_ARCHIVE_SHA256=out["archive_sha256"])
        self.env.update(INDEX_ARTIFACT_ID="77", INDEX_SHA256=out["manifest_sha256"])
        self.needs = {
            job: {"result": "success"}
            for job in ("unit", "municipal-index", "build-region")
        }
        self.needs["municipal-index"]["outputs"] = {**out, "artifact_id": "77"}

    def consume(self, region="buceo"):
        cli.main(["consume", *self.args, region, str(self.results / region)])

        # The catalog is staging-only and never travels in a world package.
        (self.results / region / "catalog.json").rename(self.bundle.parent / f"{region}.catalog")
        outputs = self.needs["build-region"].setdefault("outputs", {})
        for line in self.output.read_text().splitlines():
            if line.startswith("admission_"):
                key, value = line.split("=", 1)
                outputs[key] = value

        plan = (self.results / region / "region-plan.json").read_bytes()
        from regional_batch_laz import _identity, pool

        revision = cli.digest((self.bundle.parent / f"{region}.catalog").read_bytes())
        scope, layout, jobs = _identity(revision, revision, json.loads(plan)["sources"])
        records = {
            job["id"]: pool.receipt(scope, layout, job, "downloaded", cli.digest(job["id"].encode()), 1024)
            for job in jobs
        }
        (self.results / region / "receipts.json").write_bytes(encoded(records))
        pin = cli.digest(encoded(records))
        tiles = json.loads(plan)["tiles"]
        outputs["receipts_" + region.replace("-", "_")] = pin
        report = {
            "kind": "regional-area-report",
            "admittedPlanSHA256": cli.digest(plan),
            "receiptsSHA256": pin,
            "sectors": [{"id": t["id"], "status": "terrain-prepared", "points": 8836,
                         "knownVertices": 16641, "totalVertices": 16641, "meshTriangles": 32768}
                        for t in json.loads(plan)["tiles"]],
            "schemaVersion": 1,
            "seams": [
                {"tiles": [a["id"], b["id"]], "passed": True, "samples": 129, "compared": 129,
                 "missingMismatch": 0, "missingBoth": 0, "toleranceM": .005, "maxDifferenceM": 0}
                for a in tiles for b in tiles
                if [y - x for x, y in zip(a["index"], b["index"])] in ([1, 0], [0, 1])
            ],
        }
        self.package(region, report)

    def package(self, region, report):
        blob = encoded(report)
        (self.results / region / "area.json").write_bytes(blob)
        root = self.bundle.parent / "packages" / region
        (root / "metadata").mkdir(parents=True, exist_ok=True)
        sha = cli.digest(blob)
        ref = {"path": f"metadata/{sha}.json", "sha256": sha, "bytes": len(blob)}
        (root / ref["path"]).write_bytes(blob)
        (root / "world.json").write_bytes(encoded({"reports": {"area": ref}}))

    def check(self):
        self.env["NEEDS_JSON"] = json.dumps(self.needs)
        cli.main(["check", *self.args, str(self.results), "--packages", str(self.bundle.parent / "packages")])

    def test_complete_matrix_and_mixed_receipt(self):
        self.capture()
        for region in cli.pf.REGIONS:
            self.consume(region)
        self.check()
        self.assertEqual(self.read.call_count, 4)
        for status in ("failure", "skipped", "cancelled"):
            self.needs["build-region"]["result"] = status
            with self.assertRaisesRegex(ValueError, "upstream"):
                self.check()
        self.needs["build-region"]["result"] = "success"
        receipt = self.results / "centro" / "preflight.json"
        old = json.loads(receipt.read_bytes())
        old["context"]["attempt"] = 2
        receipt.write_bytes(encoded(old))
        with self.assertRaisesRegex(ValueError, "Mixed"):
            self.check()

    def test_no_second_capture_and_no_receipt_substitution(self):
        self.capture()
        with self.assertRaisesRegex(ValueError, "already exists"):
            self.capture()
        self.assertEqual(self.read.call_count, 4)
        for region in cli.pf.REGIONS:
            self.consume(region)
        self.needs["municipal-index"]["outputs"]["artifact_id"] = "88"
        with self.assertRaisesRegex(ValueError, "Producer output"):
            self.check()
        self.needs["municipal-index"]["outputs"]["artifact_id"] = "77"
        path = self.results / "buceo" / "region-plan.json"
        plan = json.loads(path.read_bytes())
        plan["sources"][0]["cacheStatus"] = "cached"
        path.write_bytes(encoded(plan))
        with self.assertRaisesRegex(ValueError, "Mixed or changed"):
            self.check()

    def test_missing_region_and_partial_rerun(self):
        self.capture()
        self.consume()
        with self.assertRaisesRegex(ValueError, "region set"):
            self.check()
        self.env["GITHUB_RUN_ATTEMPT"] = "2"
        with self.assertRaisesRegex(ValueError, "artifact identity"):
            self.consume("centro")
        self.meta["name"] = self.meta["name"].replace("-31-1-", "-31-2-")
        self.metadata.write_bytes(encoded(self.meta))
        with self.assertRaisesRegex(ValueError, "CI execution"):
            self.consume("centro")
        self.assertFalse((self.results / "centro").exists())

    def test_untrusted_inputs(self):
        self.capture()
        for changes in (
            {"id": 78},
            {"expired": True},
            {"name": "other"},
            {"workflow_run": {"id": 32, "repository_id": 123}},
            {"workflow_run": {"id": 31, "repository_id": 456}},
        ):
            self.metadata.write_bytes(encoded({**self.meta, **changes}))
            with self.assertRaisesRegex(ValueError, "artifact identity"):
                self.consume()
        self.metadata.write_bytes(encoded(self.meta))
        with (
            patch.dict(self.env, INDEX_SHA256="0" * 64),
            self.assertRaisesRegex(ValueError, "digest"),
        ):
            self.consume()
        self.clock.now.return_value = NOW + timedelta(seconds=1801)
        with self.assertRaisesRegex(ValueError, "timestamp"):
            self.consume()
        self.assertEqual(list(self.results.iterdir()), [])

    def test_redirect_and_oversize(self):
        first = next(iter(self.data))

        def reject(url, timeout):
            response = self.response(url, timeout)
            response.geturl = lambda: "https://other.invalid/"
            return response

        self.read.side_effect = reject
        with self.assertRaisesRegex(ValueError, "HTTP"):
            self.capture()
        handler = self.opener.call_args.args[0]
        for target in ("https://other.invalid/", "http://montevideo.gub.uy/", first):
            self.assertIsNone(
                handler.redirect_request(
                    Request(first), None, 302, "redirect", {}, target
                )
            )
        with patch.object(cli, "LIMIT", 16), self.assertRaisesRegex(ValueError, "size"):
            self.read.side_effect = self.response
            self.capture()
        self.assertFalse(self.bundle.exists())
        self.assertEqual(self.output.read_bytes(), b"")

    def test_no_retry_or_partial_output(self):
        first = next(iter(self.data))
        self.read.side_effect = [
            self.response(first, 18),
            HTTPError(first, 503, "error", {}, None),
        ]
        with self.assertRaises(HTTPError):
            self.capture()
        self.assertEqual(self.read.call_count, 2)
        self.assertFalse(self.bundle.exists())
        self.assertEqual(self.output.read_bytes(), b"")

    def test_wrong_checkout_or_existing_capture(self):
        with (
            patch.dict(self.env, GITHUB_SHA="b" * 40),
            self.assertRaisesRegex(ValueError, "Checkout"),
        ):
            self.capture()
        self.bundle.mkdir()
        with self.assertRaisesRegex(ValueError, "already exists"):
            self.capture()
        self.read.assert_not_called()

    def test_queue_and_late_audit(self):
        self.capture()
        for region, minute in zip(cli.pf.REGIONS, (1, 15, 30), strict=True):
            self.clock.now.return_value = NOW + timedelta(minutes=minute)
            self.consume(region)
        self.clock.now.return_value = NOW + timedelta(minutes=69)
        self.check()
        self.assertEqual(self.read.call_count, 4)
        proofs = self.needs["build-region"]["outputs"]
        with (
            patch.dict(proofs, admission_centro=proofs["admission_buceo"]),
            self.assertRaisesRegex(ValueError, "admission"),
        ):
            self.check()
        path = self.results / "buceo" / "preflight.json"
        data = json.loads(path.read_bytes())
        for minute, reason in ((-1, "timestamp"), (31, "timestamp"), (70, "Future")):
            stamp = (NOW + timedelta(minutes=minute)).isoformat().replace("+00:00", "Z")
            path.write_bytes(encoded(dict(data, admittedAt=stamp)))
            with self.assertRaisesRegex(ValueError, "admission"):
                self.check()
            with (
                patch.dict(proofs, admission_buceo=cli.digest(path.read_bytes())),
                self.assertRaisesRegex(ValueError, reason),
            ):
                self.check()

    def test_oldest_page_limits_admission_and_replay(self):
        self.data[next(iter(self.data))]["timeStamp"] = "2026-12-31T23:55:00Z"
        self.capture()
        self.clock.now.return_value = NOW + timedelta(minutes=25, microseconds=1)
        with self.assertRaisesRegex(ValueError, "timestamp"):
            self.consume()
        self.assertFalse(list(self.results.iterdir()))
        self.assertNotIn("admission_", self.output.read_text())
        self.clock.now.return_value = NOW + timedelta(minutes=25)
        for region in cli.pf.REGIONS:
            self.consume(region)
        self.clock.now.return_value = NOW + timedelta(minutes=65)
        self.check()
        path = self.results / "buceo" / "preflight.json"
        data = json.loads(path.read_bytes())
        path.write_bytes(encoded(dict(data, admittedAt="2027-01-01T00:25:00.000001Z")))
        self.needs["build-region"]["outputs"]["admission_buceo"] = cli.digest(
            path.read_bytes()
        )
        with self.assertRaisesRegex(ValueError, "timestamp"):
            self.check()

    def test_partial_rerun_at_audit(self):
        self.capture()
        for region in cli.pf.REGIONS:
            self.consume(region)
        with patch.dict(self.env, GITHUB_RUN_ATTEMPT="2"):
            self.meta["name"] = self.meta["name"].replace("-31-1-", "-31-2-")
            self.metadata.write_bytes(encoded(self.meta))
            with self.assertRaisesRegex(ValueError, "CI execution"):
                self.check()

    def test_one_clock_sample_on_inclusive_boundary(self):
        self.capture()
        end = NOW + timedelta(minutes=30)
        self.clock.now.reset_mock()
        self.clock.now.side_effect = [end, end + timedelta(microseconds=1)]
        self.consume()
        self.clock.now.assert_called_once_with(cli.pf.UTC)
        receipt = json.loads((self.results / "buceo" / "preflight.json").read_bytes())
        self.assertEqual(receipt["admittedAt"], "2027-01-01T00:30:00Z")
        with self.assertRaisesRegex(ValueError, "timestamp"):
            self.consume("centro")

    def test_exact_admission_outputs(self):
        self.capture()
        for region in cli.pf.REGIONS:
            self.consume(region)
        outputs = self.needs["build-region"]["outputs"]
        for bad in (
            {**outputs, "admission_backup": outputs["admission_buceo"]},
            {k: v for k, v in outputs.items() if k != "admission_centro"},
        ):
            with (
                patch.dict(outputs, bad, clear=True),
                self.assertRaisesRegex(ValueError, "admission outputs"),
            ):
                self.check()

    def test_pr_head_and_merge_checkout_are_distinct(self):
        head = "b" * 40
        event = self.metadata.with_name("event.json")
        event.write_bytes(encoded({"pull_request": {"head": {"sha": head}}}))
        self.env.update(GITHUB_EVENT_NAME="pull_request", GITHUB_EVENT_PATH=str(event))
        self.capture()
        with self.assertRaisesRegex(ValueError, "workflow head"):
            self.consume()
        self.meta["workflow_run"]["head_sha"] = head
        self.metadata.write_bytes(encoded(self.meta))
        for region in cli.pf.REGIONS:
            self.consume(region)
        self.check()
        with (
            patch.dict(self.env, GITHUB_SHA=head),
            self.assertRaisesRegex(ValueError, "Checkout"),
        ):
            self.check()
        with (
            patch.dict(self.env, GITHUB_EVENT_NAME="workflow_dispatch"),
            self.assertRaisesRegex(ValueError, "workflow head"),
        ):
            self.check()

    def test_zip_bound_to_independent_metadata(self):
        self.capture()
        for field, value in (
            ("digest", "sha256:" + "0" * 64),
            ("digest", None),
            ("size_in_bytes", 1),
        ):
            self.metadata.write_bytes(encoded({**self.meta, field: value}))
            with self.assertRaisesRegex(ValueError, "ZIP size or digest"):
                self.consume()
        self.metadata.write_bytes(encoded(self.meta))
        for region in cli.pf.REGIONS:
            self.consume(region)
        # The payload remains readable, but changing the ZIP comment changes its digest.
        with ZipFile(self.archive, "a") as archive:
            archive.comment = b"changed"
        with self.assertRaisesRegex(ValueError, "ZIP size or digest"):
            self.check()
        self.meta.update(
            digest="sha256:" + cli.digest(self.archive.read_bytes()),
            size_in_bytes=self.archive.stat().st_size,
        )
        self.metadata.write_bytes(encoded(self.meta))
        with self.assertRaisesRegex(ValueError, "Producer ZIP"):
            self.check()
        self.env["INDEX_ARCHIVE_SHA256"] = self.meta["digest"]
        self.needs["municipal-index"]["outputs"]["archive_sha256"] = self.meta["digest"]
        with self.assertRaisesRegex(ValueError, "Mixed or changed"):
            self.check()

    def test_zip_rejects_extra_paths_even_with_matching_metadata(self):
        self.capture()
        with ZipFile(self.archive, "a") as archive:
            archive.writestr("../unused", b"extra")
        self.meta.update(
            digest="sha256:" + cli.digest(self.archive.read_bytes()),
            size_in_bytes=self.archive.stat().st_size,
        )
        self.metadata.write_bytes(encoded(self.meta))
        self.env["INDEX_ARCHIVE_SHA256"] = self.meta["digest"]
        with self.assertRaisesRegex(ValueError, "ZIP members"):
            self.consume()
        self.assertFalse(list(self.results.iterdir()))

    def test_reject_wrong_report_bindings(self):
        self.capture()
        for region in cli.pf.REGIONS:
            self.consume(region)
        path = self.results / "buceo" / "area.json"
        report = json.loads(path.read_bytes())
        for field, value in (
            ("admittedPlanSHA256", "0" * 64),
            ("receiptsSHA256", cli.digest(b"centro")),
            ("sectors", report["sectors"][:1]),
            ("seams", []),
            ("seams", [{"passed": False}]),
        ):
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, "Terrain binding"):
                path.write_bytes(encoded({**report, field: value}))
                self.check()
        path.write_bytes(encoded(report))
        self.needs["build-region"]["outputs"].pop("receipts_centro")
        with self.assertRaisesRegex(ValueError, "admission outputs"):
            self.check()

    def test_packaged_area_and_exact_neighbors(self):
        self.capture()
        for region in cli.pf.REGIONS:
            self.consume(region)
        area = self.results / "centro" / "area.json"
        report = json.loads(area.read_bytes())
        area.write_bytes(encoded(dict(report, extra=True)))
        with self.assertRaisesRegex(ValueError, "Packaged terrain"):
            self.check()
        seams = report["seams"]
        for bad in (seams[:1] * 4, seams[:-1], [dict(seams[0], tiles=["x0_y0", "x1_y0"]), *seams[1:]]):
            self.package("centro", dict(report, seams=bad))
            with self.assertRaisesRegex(ValueError, "seam set"):
                self.check()

    def test_strict_area_counts(self):
        self.capture()
        for region in cli.pf.REGIONS:
            self.consume(region)
        folder = self.results / "buceo"
        report = json.loads((folder / "area.json").read_bytes())
        edge = report["seams"][0]
        # Rebind the package too, so only the metrics can reject the report.
        for change in (dict(schemaVersion=True), dict(seams=[dict(edge, compared=True, missingBoth=128)])):
            self.package("buceo", dict(report, **change))
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, "seam set"):
                self.check()

        plan = json.loads((folder / "region-plan.json").read_bytes())
        package = self.bundle.parent / "packages" / "buceo"

        def verify(candidate):
            self.package("buceo", candidate)
            cli._verify_area(package, candidate, plan)

        for changes in (
            dict(samples=129.0), dict(compared=129.0), dict(missingBoth=False),
            dict(missingMismatch=False), dict(compared=130, missingBoth=-1),
            dict(compared=0, missingBoth=129), dict(compared=128, missingBoth=0),
            dict(compared=128, missingBoth=1), dict(missingMismatch=1),
            dict(maxDifferenceM=False), dict(maxDifferenceM=.005001), dict(maxDifferenceM=-1),
        ):
            with self.subTest(edge=changes), self.assertRaises(ValueError):
                verify(dict(report, seams=[dict(edge, **changes)]))
        a, b = report["sectors"]
        for changes in (
            dict(points=True), dict(points=0), dict(meshTriangles=True), dict(meshTriangles=0),
            dict(meshTriangles=32769), dict(knownVertices=16642), dict(totalVertices=16641.0),
            dict(knownVertices=2), dict(meshTriangles=32767),
            dict(knownVertices=150, meshTriangles=320),
            dict(knownVertices=16637, meshTriangles=32767),
        ):
            with self.subTest(sector=changes), self.assertRaises(ValueError):
                verify(dict(report, sectors=[dict(a, **changes), b]))
        # One real comparison still passes at the existing tolerance with partial coverage.
        partial = [dict(t, knownVertices=16513, meshTriangles=32513) for t in (a, b)]
        verify(dict(report, sectors=partial, seams=[dict(edge, compared=1, missingBoth=128, maxDifferenceM=.005)]))

    def test_cross_region_sheet_even_with_matching_individual_digests(self):
        self.capture()
        for region in cli.pf.REGIONS:
            self.consume(region)
        folder = self.results / "centro-east"
        path = folder / "receipts.json"
        records = json.loads(path.read_bytes())
        records["B"]["sha256"] = "e" * 64
        path.write_bytes(encoded(records))
        with self.assertRaisesRegex(ValueError, "Untrusted receipt digest"):
            self.check()
        pin = cli.digest(encoded(records))
        self.needs["build-region"]["outputs"]["receipts_centro_east"] = pin
        report = json.loads((folder / "area.json").read_bytes())
        self.package("centro-east", dict(report, receiptsSHA256=pin))
        with self.assertRaisesRegex(ValueError, "shared LAZ"):
            self.check()

    def test_raw_receipts_and_cross_region_consistency(self):
        self.capture()
        for region in cli.pf.REGIONS:
            self.consume(region)
        folder = self.results / "centro-east"
        path = folder / "receipts.json"
        raw = path.read_bytes()
        report = json.loads((folder / "area.json").read_bytes())
        outputs = self.needs["build-region"]["outputs"]

        def check_rebound(payload, reason):
            path.write_bytes(payload)
            pin = cli.digest(payload)
            outputs["receipts_centro_east"] = pin
            self.package("centro-east", dict(report, receiptsSHA256=pin))
            with self.assertRaisesRegex(ValueError, reason):
                self.check()

        for key in (b'"B":', b'"bytes":'):
            duplicate = raw.replace(key, key + b'0,' + key, 1)
            self.assertNotEqual(raw, duplicate)
            self.assertEqual(json.loads(raw), json.loads(duplicate))
            path.write_bytes(duplicate)
            with self.assertRaisesRegex(ValueError, "Untrusted receipt digest"):
                self.check()
            check_rebound(duplicate, "Noncanonical")
            outputs["receipts_centro_east"] = cli.digest(raw)
            self.package("centro-east", report)
        for field, value, reason in (
            ("schemaVersion", True, "Malformed"),
            ("status", "cached", "Conflicting shared"),
            ("status", "prior-artifact", "Conflicting shared"),
            ("bytes", 1025, "Conflicting shared"),
            ("sha256", "f" * 64, "Conflicting shared"),
        ):
            with self.subTest(field=field, value=value):
                records = json.loads(raw)
                records["B"][field] = value
                check_rebound(encoded(records), reason)
