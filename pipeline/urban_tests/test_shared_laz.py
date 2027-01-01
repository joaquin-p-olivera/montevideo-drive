"""Synthetic catalog, compressed points and independent regional outputs."""

import json
import unittest
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import regional_batch_laz as batch
import regional_catalog_preflight as pf
from regional_shared_laz import verify_shared_receipts
from regional_world import digest, encoded
from test_batch_laz import cloud
from test_catalog_preflight import CONTEXT, NOW, pages
from test_lidar_catalog import Response


class SharedLaz(unittest.TestCase):
    def setUp(self):
        for target in (
            "socket.getaddrinfo",
            "socket.socket.connect",
            "lidar_catalog.urlopen",
        ):
            self.enterContext(
                patch(target, side_effect=AssertionError("Network forbidden"))
            )
        raw = {url: encoded(page) for url, page in pages().items()}
        _, self.catalog, self.plans = pf._build(raw.__getitem__, CONTEXT, NOW)
        self.raw, self.pins = {}, {}
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.initial = cloud(2.0)
        for region in pf.REGIONS:
            self.stage(region, self.initial)

    def stage(self, region, data, epoch=None):
        plan = self.plans[region]
        cache = Path(self.enterContext(TemporaryDirectory(dir=self.root)))
        with patch.object(
            batch, "_open", side_effect=lambda *a, **kw: Response(data, len(data))
        ):
            staged = batch.stage(
                plan,
                self.catalog,
                cache,
                epoch,
                admitted_plan_sha256=digest(encoded(plan)),
            )
        self.raw[region] = encoded(staged["sourceReceipts"])
        self.pins[region] = staged["receiptsSHA256"]

    def check(self, **kw):
        verify_shared_receipts(self.catalog, self.plans, self.raw, self.pins, **kw)

    def test_matching_observations_and_independent_cold_download(self):
        self.assertEqual(set(json.loads(self.raw["centro-east"])), {"A", "B"})
        self.check()
        # Both fresh receipt sets have correct independent pins. Only the
        # comparison across workers can catch a different initial observation.
        self.stage("centro-east", cloud(11.0))
        with self.assertRaisesRegex(ValueError, "Conflicting shared"):
            self.check()

    def test_epoch_must_come_from_the_same_approved_snapshot(self):
        self.stage("centro-east", self.initial, "changed")
        with self.assertRaisesRegex(ValueError, "authoritative"):
            self.check()
        for region in pf.REGIONS:
            self.stage(region, self.initial, "reviewed")
        self.check(epoch="reviewed")
        with self.assertRaises(ValueError):
            self.check()

    def test_wrong_digest_and_region_matrix(self):
        for mapping in (self.raw, self.pins, self.plans):
            with patch.dict(mapping):
                del mapping["centro"]
                with self.assertRaisesRegex(ValueError, "matrix"):
                    self.check()
            with (
                patch.dict(mapping, unknown=None),
                self.assertRaisesRegex(ValueError, "matrix"),
            ):
                self.check()
        with (
            patch.dict(self.pins, buceo=self.pins["centro"]),
            self.assertRaisesRegex(ValueError, "digest"),
        ):
            self.check()
        self.pins["buceo"] = self.pins["centro"]
        self.raw["buceo"] = self.raw["centro"]
        with self.assertRaisesRegex(ValueError, "sheet set"):
            self.check()

    def test_even_repinned_invalid_receipts_fail(self):
        original = json.loads(self.raw["centro-east"])
        for name, change in {
            "missing": lambda r: r.pop("A"),
            "extra": lambda r: r.update(C=r["B"]),
            "substitution": lambda r: r.update(A=r["B"]),
            "shape": lambda r: r["A"].update(extra=1),
            "schema": lambda r: r["A"].update(schemaVersion=True),
            "size": lambda r: r["A"].update(bytes=True),
            "missing hash": lambda r: r["A"].pop("sha256"),
            "invalid hash": lambda r: r["A"].update(sha256="x" * 64),
            "filename": lambda r: r["A"].update(filename="foreign.laz"),
            "catalog": lambda r: r["A"].update(planRevision="0" * 64),
            "key": lambda r: r["A"].update(key="0" * 64),
        }.items():
            records = deepcopy(original)
            change(records)
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.repinned(encoded(records))

    def repinned(self, raw):
        self.raw["centro-east"] = raw
        self.pins["centro-east"] = digest(raw)
        self.check()

    def test_same_size_changed_sha_or_same_sha_changed_size(self):
        for field, value in (("sha256", "d" * 64), ("bytes", len(self.initial) + 1)):
            records = json.loads(self.raw["centro"])
            records["A"][field] = value
            with (
                self.subTest(field=field),
                self.assertRaisesRegex(ValueError, "Conflicting shared"),
            ):
                self.repinned(encoded(records))

    def test_duplicate_wire_keys(self):
        raw = self.raw["centro-east"]
        for duplicate in (
            b'{"A":{},' + raw[1:],
            raw.replace(b'"bytes":', b'"bytes":0,"bytes":', 1),
        ):
            with self.assertRaisesRegex(ValueError, "Noncanonical"):
                self.repinned(duplicate)

    def test_changed_admitted_descriptor(self):
        source = self.plans["centro-east"]["sources"][0]
        for key, value in (
            ("url", "https://example.invalid/a"),
            ("bounds", [1, 2, 3, 4]),
            ("filename", "wrong.laz"),
        ):
            with (
                patch.dict(source, {key: value}),
                self.assertRaisesRegex(ValueError, "plan mismatch"),
            ):
                self.check()
        with (
            patch.dict(self.catalog, source="another"),
            self.assertRaisesRegex(ValueError, "catalog identity"),
        ):
            self.check()
