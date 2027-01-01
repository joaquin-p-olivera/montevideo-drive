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
