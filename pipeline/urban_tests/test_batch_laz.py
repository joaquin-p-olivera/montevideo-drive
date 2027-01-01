"""Only synthetic compressed point clouds in a private temporary cache."""

import json
import os
import unittest
from contextlib import redirect_stdout
from copy import deepcopy
from io import BytesIO, StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import laspy
import lidar_catalog as lc
import numpy as np
import regional_area as area
import regional_batch
import regional_batch_laz as batch
from pyproj import CRS
from regional_world import digest, encoded
from test_lidar_catalog import Response, catalog, fake_laz, feature


def cloud(z):
    header = laspy.LasHeader(point_format=3, version="1.2")
    header.add_crs(CRS.from_epsg(5382))
    data = laspy.LasData(header)
    data.x = np.array([580010.0, 580011.0])
    data.y = np.array([6137800.0, 6137801.0])
    data.z = np.array([z, z + 1.0])
    buf = BytesIO()
    data.write(buf, do_compress=True)
    return buf.getvalue()


def sheet(sid):
    return feature(
        sid,
        [579900, 6137600, 580600, 6138050],
        "https://imnube.montevideo.gub.uy/share/s/synthetic/content/"
        + lc.filename(sid),
    )


class BatchReceipts(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.cache = self.root / "cache"
        self.raw = self.cache / lc.filename("A")
        self.receipt = self.cache / (self.raw.name + ".receipt.json")
        self.data = cloud(2.0)
        self.catalog = catalog(sheet("A"))
        self.plan = lc.source_plan(self.catalog, indices=[[0, -9], [1, -9]])
        for target in (
            "socket.getaddrinfo",
            "socket.socket.connect",
            "lidar_catalog.urlopen",
            "lidar_catalog.stage",
        ):
            self.enterContext(
                patch(target, side_effect=AssertionError("Network or legacy staging"))
            )
        self.open = self.enterContext(
            patch.object(batch, "build_opener")
        ).return_value.open
        self.open.side_effect = self.response

    def response(self, url, timeout):
        result = Response(self.data, len(self.data))
        result.status = 200
        result.geturl = lambda: url
        return result

    def stage(self, pin=None, epoch="2024-a"):
        return batch.stage(self.plan, self.catalog, self.cache, epoch, pin)

    def snapshot(self):
        return {
            p.name: p.read_bytes() for p in self.cache.iterdir() if p.name != ".lock"
        }

    def test_download_cli_and_reuse(self):
        index = self.root / "catalog.json"
        lc.write_json(index, self.catalog)

        def invoke(name, *extra):
            out = self.root / name
            argv = [
                "regional_batch.py",
                "download",
                "--catalog",
                str(index),
                "--region",
                "buceo",
                "--cache-dir",
                str(self.cache),
                "--out",
                str(out),
                *extra,
            ]
            with patch("sys.argv", argv), redirect_stdout(StringIO()):
                regional_batch.main()
            return json.loads(out.read_bytes())

        first = invoke("cold")
        self.assertEqual(first["sources"][0]["cacheStatus"], "downloaded")
        receipt = first["sourceReceipts"]["A"]
        self.assertEqual(
            (receipt["bytes"], receipt["sha256"]), (len(self.data), digest(self.data))
        )
        self.assertEqual(
            first["receiptsSHA256"], digest(encoded(first["sourceReceipts"]))
        )
        before = self.snapshot()
        with self.assertRaisesRegex(ValueError, "external receipt"):
            invoke("untrusted")
        self.assertFalse((self.root / "untrusted").exists())
        warm = invoke("warm", "--receipts-sha256", first["receiptsSHA256"])
        self.assertEqual(warm["sources"][0]["cacheStatus"], "cached")
        self.assertEqual(warm["sourceReceipts"], first["sourceReceipts"])
        self.assertEqual(before, self.snapshot())
        self.open.assert_called_once()

    def test_no_rebinding(self):
        pin = self.stage()["receiptsSHA256"]
        before = self.snapshot()
        for field, value in (
            ("bounds", [579901, 6137600, 580600, 6138050]),
            ("url", self.plan["sources"][0]["url"].replace("synthetic", "another")),
        ):
            with (
                self.subTest(field=field),
                patch.dict(self.catalog["sheets"][0], {field: value}),
                patch.dict(self.plan["sources"][0], {field: value}),
                self.assertRaisesRegex(ValueError, "receipt"),
            ):
                self.stage(pin)
        with self.assertRaisesRegex(ValueError, "receipt"):
            self.stage(pin, "2024-b")
        with (
            patch.dict(self.plan["sources"][0], filename="other.laz"),
            self.assertRaisesRegex(ValueError, "source record"),
        ):
            self.stage(pin)
        with (
            patch.dict(self.catalog, source="wrong"),
            self.assertRaisesRegex(ValueError, "municipal source"),
        ):
            self.stage(pin)
        self.assertEqual(self.snapshot(), before)
        self.open.assert_called_once()

    def test_untrusted_cache(self):
        pin = self.stage()["receiptsSHA256"]
        receipt = json.loads(self.receipt.read_bytes())
        changed = self.data[:-1] + bytes([self.data[-1] ^ 1])
        for raw, record in (
            (self.data, None),
            (None, receipt),
            (self.data, dict(receipt, sha256="wrong")),
            (self.data, dict(receipt, bytes=len(self.data) + 1)),
            (self.data, dict(receipt, sha256=digest(self.data[:375]))),
            (self.data[:-1], receipt),
            (changed, receipt),
            (changed, dict(receipt, sha256=digest(changed))),
            (
                fake_laz(),
                dict(receipt, sha256=digest(fake_laz()), bytes=len(fake_laz())),
            ),
        ):
            with self.subTest(bytes=len(raw or b""), record=record):
                self.raw.unlink(missing_ok=True)
                self.receipt.unlink(missing_ok=True)
                if raw is not None:
                    self.raw.write_bytes(raw)
                    self.assertTrue(lc.plausible_laz(self.raw))
                if record is not None:
                    self.receipt.write_bytes(encoded(record))
                before = self.snapshot()
                with self.assertRaises(ValueError):
                    self.stage(pin)
                self.assertEqual(before, self.snapshot())
        self.open.assert_called_once()

    def test_bad_legacy_receipt_even_if_pinned(self):
        self.stage()
        old = json.loads(self.receipt.read_bytes())
        for changed in (
            dict(old, bytes=len(self.data) + 1),
            dict(old, sha256=digest(self.data[:375])),
        ):
            self.receipt.write_bytes(encoded(changed))
            with self.assertRaisesRegex(ValueError, "size or digest"):
                self.stage(digest(encoded({"A": changed})))
        self.raw.write_bytes(fake_laz())
        forged = dict(old, bytes=len(fake_laz()), sha256=digest(fake_laz()))
        self.receipt.write_bytes(encoded(forged))
        with self.assertRaises((ValueError, laspy.errors.LaspyException)):
            self.stage(digest(encoded({"A": forged})))
        self.open.assert_called_once()

    def test_untrusted_redirect_and_link(self):
        response = self.response("https://untrusted.invalid/A.laz", 300)
        self.open.side_effect = [response]
        with self.assertRaisesRegex(ValueError, "complete municipal"):
            self.stage()
        foreign = self.root / "foreign"
        foreign.write_bytes(self.data)
        self.raw.symlink_to(foreign)
        with self.assertRaisesRegex(ValueError, "Linked"):
            self.stage()
        self.assertTrue(self.raw.is_symlink())
        self.assertEqual(foreign.read_bytes(), self.data)
        self.open.assert_called_once()

    def test_same_url_different_bytes_cold_recovery(self):
        pin = self.stage()["receiptsSHA256"]
        before = self.snapshot()
        original = self.cache
        self.cache = self.root / "recovery"
        self.data = cloud(8.0)
        with self.assertRaisesRegex(ValueError, "trusted pin"):
            self.stage(pin)
        self.assertEqual(self.snapshot(), {})
        self.assertNotEqual(self.stage(epoch="2024-b")["receiptsSHA256"], pin)
        self.cache = original
        self.assertEqual(before, self.snapshot())

    def test_partial_transfer_or_publish(self):
        second = catalog(sheet("A"), sheet("B"))
        plan = lc.source_plan(second, indices=[[0, -9], [1, -9]])
        pristine = deepcopy(plan)
        url = plan["sources"][1]["url"]
        partial = self.response(url, 300)
        partial.headers["Content-Length"] = str(len(self.data) + 1)
        self.open.side_effect = [self.response(plan["sources"][0]["url"], 300), partial]
        with self.assertRaisesRegex(ValueError, "Incomplete HTTP"):
            batch.stage(plan, second, self.cache)
        self.assertEqual(self.snapshot(), {})
        self.open.side_effect = self.response
        link = os.link

        def interrupt(src, dst):
            if dst.name.endswith("B.laz.receipt.json"):
                raise OSError("interrupted")
            link(src, dst)

        with (
            patch.object(batch.os, "link", interrupt),
            self.assertRaisesRegex(OSError, "interrupted"),
        ):
            batch.stage(plan, second, self.cache)
        self.assertEqual(self.snapshot(), {})
        self.assertEqual(pristine, plan)

    def test_header_only_and_http_partial(self):
        response = self.response(self.plan["sources"][0]["url"], 300)
        response.status = 206
        self.open.side_effect = [response]
        with self.assertRaisesRegex(ValueError, "complete municipal"):
            self.stage()
        self.open.side_effect = self.response
        self.data = fake_laz()
        with self.assertRaises((ValueError, laspy.errors.LaspyException)):
            self.stage()
        self.assertEqual(self.snapshot(), {})

    def test_bound_terrain_rejects_replacement_before_reuse(self):
        staged = self.stage()
        pin = staged["receiptsSHA256"]
        target = self.root / "terrain"
        terrain_cache = self.root / "terrain-cache"
        self.raw.write_bytes(self.data[:-1] + bytes([self.data[-1] ^ 1]))
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            area.run(staged, self.cache, target, receipts_sha256=pin)
        self.raw.write_bytes(cloud(11.0))  # Valid CRS and points, native Z changed by +9 m.
        with (
            patch.object(area, "terrain_keys") as keys,
            patch.object(area, "scan_sources") as scan,
            self.assertRaisesRegex(ValueError, "LAZ size"),
        ):
            area.run(staged, self.cache, target, terrain_cache=terrain_cache, receipts_sha256=pin)
        keys.assert_not_called()
        scan.assert_not_called()
        self.assertFalse(target.exists())
        self.assertFalse(terrain_cache.exists())
        # Even a matching rewritten sidecar and in-plan digest do not change the trusted pin.
        record = staged["sourceReceipts"]["A"]
        raw = self.raw.read_bytes()
        record.update(bytes=len(raw), sha256=digest(raw))
        self.receipt.write_bytes(encoded(record))
        staged["receiptsSHA256"] = digest(encoded(staged["sourceReceipts"]))
        with self.assertRaisesRegex(ValueError, "trusted pin"):
            area.run(staged, self.cache, target, receipts_sha256=pin)

    def test_bound_terrain_requires_independent_pin_and_receipts(self):
        staged = self.stage()
        pin = staged["receiptsSHA256"]
        target = self.root / "terrain"
        for bad in (None, "", "0" * 64):
            with self.subTest(pin=bad), self.assertRaises(ValueError):
                area.run(staged, self.cache, target, receipts_sha256=bad)
        for key in ("sourceReceipts", "receiptsSHA256", "sourceEpoch"):
            broken = deepcopy(staged)
            del broken[key]
            with self.subTest(key=key), self.assertRaises(ValueError):
                area.run(broken, self.cache, target, receipts_sha256=pin)
        with patch.dict(staged, sourceEpoch="changed"), self.assertRaises(ValueError):
            area.run(staged, self.cache, target, receipts_sha256=pin)
        with patch.dict(staged["sources"][0], bounds=[1, 2, 3, 4]), self.assertRaises(ValueError):
            area.run(staged, self.cache, target, receipts_sha256=pin)
        with self.assertRaises(ValueError):
            area.run(self.plan, self.cache, target)  # Stripped plan, sidecar still present.
        self.receipt.unlink()
        with self.assertRaises(ValueError):
            area.run(staged, self.cache, target, receipts_sha256=pin)
        self.receipt.write_bytes(encoded({}))
        with self.assertRaises(ValueError):
            area.run(staged, self.cache, target, receipts_sha256=pin)
        self.receipt.write_bytes(encoded(staged["sourceReceipts"]["A"]))
        for path in (self.receipt, self.raw):
            original = path.read_bytes()
            path.unlink()
            path.symlink_to(self.root / "missing")
            with self.assertRaises(ValueError):
                area.run(staged, self.cache, target, receipts_sha256=pin)
            path.unlink()
            path.write_bytes(original)
        self.assertFalse(target.exists())

    def test_area_cli_reads_verified_snapshot_after_cache_change(self):
        staged = self.stage()
        plan = self.root / "plan.json"
        lc.write_json(plan, staged)
        target = self.root / "terrain"
        argv = [
            "regional_area.py", "--plan", str(plan), "--cache-dir", str(self.cache),
            "--out", str(target), "--write-cloud",
        ]
        with patch("sys.argv", argv), self.assertRaisesRegex(ValueError, "external receipt"):
            area.main()
        scan = area.scan_sources

        def replace(sectors, sources, cache, *args):
            self.assertNotEqual(cache, self.cache)
            self.raw.write_bytes(cloud(11.0))
            self.assertEqual((cache / self.raw.name).read_bytes(), self.data)
            return scan(sectors, sources, cache, *args)

        with (
            patch("sys.argv", argv + ["--receipts-sha256", staged["receiptsSHA256"]]),
            patch.object(area, "scan_sources", side_effect=replace) as invoked,
            redirect_stdout(StringIO()),
        ):
            area.main()
        invoked.assert_called_once()
        self.assertFalse(invoked.call_args.args[2].exists())
        cloud_path = target / staged["tiles"][0]["id"] / "context.laz"
        self.assertEqual(list(laspy.read(cloud_path).z), [2.0, 3.0])

    def test_plan_failure_rolls_back_new_pairs_and_allows_safe_retry(self):
        plan = self.root / "plans" / "out.json"

        def run():
            return batch.stage(self.plan, self.catalog, self.cache, output=plan)

        write = lc.write_json
        link = os.link

        def fail_write(path, value):
            if "sourceReceipts" in value:
                raise OSError("plan write")
            write(path, value)

        def fail_link(src, dst):
            if dst == plan:
                raise OSError("plan link")
            link(src, dst)

        for failure in (patch.object(lc, "write_json", fail_write), patch.object(os, "link", fail_link)):
            with failure, self.assertRaisesRegex(OSError, "plan "):
                run()
            self.assertFalse(plan.exists())
            self.assertEqual(self.snapshot(), {})
        staged = run()
        self.assertEqual(json.loads(plan.read_bytes()), staged)
        before = self.snapshot()
        with self.assertRaises(FileExistsError):
            batch.stage(self.plan, self.catalog, self.cache, pin=staged["receiptsSHA256"], output=plan)
        self.assertEqual(self.snapshot(), before)
        self.assertEqual(json.loads(plan.read_bytes()), staged)

    def test_failed_plan_link_preserves_existing_cache_subset(self):
        catalog_ab = catalog(sheet("A"), sheet("B"))
        plan = lc.source_plan(catalog_ab, indices=[[0, -9], [1, -9]])
        staged = batch.stage(plan, catalog_ab, self.cache)
        pin = staged["receiptsSHA256"]
        second = self.cache / lc.filename("B")
        second.unlink()
        (self.cache / (second.name + ".receipt.json")).unlink()
        before = self.snapshot()
        output = self.root / "plan.json"
        output.write_bytes(b"existing")
        with self.assertRaises(FileExistsError):
            batch.stage(plan, catalog_ab, self.cache, pin=pin, output=output)
        self.assertEqual(self.snapshot(), before)
        self.assertEqual(output.read_bytes(), b"existing")
        fresh = self.root / "fresh.json"
        batch.stage(plan, catalog_ab, self.cache, pin=pin, output=fresh)
        self.assertEqual(json.loads(fresh.read_bytes())["receiptsSHA256"], pin)

    def test_named_admission_cli_and_both_external_pins(self):
        plan = dict(self.plan, region=regional_batch.select_region("buceo"))
        admitted = digest(encoded(plan))
        index = self.root / "catalog.json"
        lc.write_json(index, self.catalog)
        staged = self.root / "staged.json"
        target = self.root / "terrain"
        cache = ["--cache-dir", str(self.cache)]
        download = [
            "regional_batch.py",
            "download",
            "--region",
            "buceo",
            "--catalog",
            str(index),
            "--out",
            str(staged),
            *cache,
            "--admitted-plan-sha256",
        ]
        with (
            patch("sys.argv", [*download, "0" * 64]),
            self.assertRaisesRegex(ValueError, "admitted"),
        ):
            regional_batch.main()
        self.open.assert_not_called()
        with patch("sys.argv", [*download, admitted]), redirect_stdout(StringIO()):
            regional_batch.main()
        data = json.loads(staged.read_bytes())
        self.assertEqual(data["admittedPlanSHA256"], admitted)
        pin = data["receiptsSHA256"]
        consume = [
            "regional_area.py",
            "--plan",
            str(staged),
            "--out",
            str(target),
            *cache,
        ]
        receipt_args = ["--receipts-sha256", pin]
        plan_args = ["--admitted-plan-sha256", admitted]
        for flags in (
            receipt_args,
            plan_args,
            [*receipt_args, "--admitted-plan-sha256", "e" * 64],
        ):
            with patch("sys.argv", consume + flags), self.assertRaises(ValueError):
                area.main()
            self.assertFalse(target.exists())
        with (
            patch("sys.argv", consume + receipt_args + plan_args),
            redirect_stdout(StringIO()),
        ):
            area.main()
        report = json.loads((target / "report.json").read_bytes())
        self.assertEqual(
            (report["admittedPlanSHA256"], report["receiptsSHA256"]), (admitted, pin)
        )

    def test_shared_sheet_removal_without_region_still_fails(self):
        cat = catalog(sheet("A"), sheet("B"))
        plan = lc.source_plan(cat, indices=[[0, -9], [1, -9]])
        staged = batch.stage(plan, cat, self.cache)
        pin = staged["receiptsSHA256"]
        report = area.run(
            staged, self.cache, self.root / "control", receipts_sha256=pin
        )
        self.assertEqual(report["sectors"][0]["points"], 4)
        staged["tiles"][0]["sourceSheets"].remove("B")
        with self.assertRaisesRegex(ValueError, "per-sector"):
            area.run(staged, self.cache, self.root / "broken", receipts_sha256=pin)

    def test_named_assignment_before_snapshot(self):
        # A and B shared, C west only. Every mutation retains all sheet files.
        west = feature(
            "C",
            [579900, 6137600, 580080, 6138050],
            "https://imnube.montevideo.gub.uy/share/s/synthetic/content/"
            + lc.filename("C"),
        )
        cat = catalog(sheet("A"), sheet("B"), west)
        region = regional_batch.select_region("buceo")
        plan = dict(lc.source_plan(cat, indices=region["indices"]), region=region)
        admitted = digest(encoded(plan))
        staged = batch.stage(plan, cat, self.cache, admitted_plan_sha256=admitted)
        pin = staged["receiptsSHA256"]
        target = self.root / "terrain"
        before = self.snapshot()
        for field, mutate in {
            "remove": lambda p: p["tiles"][0]["sourceSheets"].remove("B"),
            "add": lambda p: p["tiles"][1]["sourceSheets"].append("C"),
            "move": lambda p: p["tiles"][1]["sourceSheets"].append(
                p["tiles"][0]["sourceSheets"].pop()
            ),
            "order": lambda p: p["tiles"][0]["sourceSheets"].reverse(),
            "sectors": lambda p: p["tiles"].pop(),
            "region": lambda p: p["region"].update(id="centro"),
            "strip": lambda p: p.pop("region"),
            "halo": lambda p: p["tiles"][0]["processingBounds"].reverse(),
            "bounds": lambda p: p["tiles"][0]["bounds"].reverse(),
            "coverage": lambda p: p.update(coverage="certified"),
            "marker": lambda p: p.update(admittedPlanSHA256="0" * 64),
        }.items():
            broken = deepcopy(staged)
            mutate(broken)
            with (
                self.subTest(field=field),
                patch.object(batch, "_regular") as opened,
                self.assertRaises(ValueError),
            ):
                area.run(
                    broken,
                    self.cache,
                    target,
                    receipts_sha256=pin,
                    admitted_plan_sha256=admitted,
                )
            opened.assert_not_called()
            self.assertFalse(target.exists())
        self.assertEqual(self.snapshot(), before)

    def test_snapshot_budget_on_output_volume_and_cleanup(self):
        staged = self.stage()
        target = self.root / "scratch" / "terrain"
        before = self.snapshot()
        needed = len(self.data) + batch.SNAPSHOT_RESERVE
        with patch.object(batch.shutil, "disk_usage") as usage:
            usage.return_value.free = needed - 1
            with (
                patch.object(batch, "_regular") as opened,
                self.assertRaisesRegex(ValueError, "scratch space"),
            ):
                area.run(
                    staged, self.cache, target, receipts_sha256=staged["receiptsSHA256"]
                )
            opened.assert_not_called()
            self.assertEqual(usage.call_args.args[0].parent, target.parent)
            self.assertEqual(list(target.parent.iterdir()), [])
            usage.return_value.free = needed
            area.run(
                staged, self.cache, target, receipts_sha256=staged["receiptsSHA256"]
            )
            self.assertEqual(list(target.parent.iterdir()), [target])
        self.assertEqual(self.snapshot(), before)
