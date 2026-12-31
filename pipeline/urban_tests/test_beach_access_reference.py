"""Offline regression for the Solano beach access reference, independent of rendering."""

import itertools
import json
import math
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import config
import world_grid
from place_reference import export_beach_access

REFERENCE = (
    Path(__file__).resolve().parents[1]
    / "reference/places/buceo-solano-beach-access.json"
)


def segment_distance(point, a, b):
    x, y = point
    dx, dy = b[0] - a[0], b[1] - a[1]
    if dx == dy == 0:
        return math.dist(point, a)
    t = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)
    t = min(1, max(0, t))
    return math.dist(point, (a[0] + t * dx, a[1] + t * dy))


class BeachAccessTests(unittest.TestCase):
    def setUp(self):
        self.record = json.loads(REFERENCE.read_bytes())
        self.tiles = world_grid.plan(config.BBOX)["tiles"]
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.out = Path(tmp.name) / "places.json"

    def test_repeatable_export_and_round_trip(self):
        export_beach_access(self.record, self.tiles, self.out)
        second = self.out.with_name("reversed.json")
        reordered = dict(reversed(self.record.items()))
        export_beach_access(reordered, reversed(self.tiles), second)
        self.assertEqual(self.out.read_bytes(), second.read_bytes())
        (row,) = json.loads(second.read_bytes())
        self.assertEqual(row["id"], "buceo-solano-beach-access")
        self.assertEqual(row["owner"], "x1_y-9")
        self.assertEqual(row["crs"], "EPSG:5382")
        self.assertEqual(row["worldXY"], [580445.4, 6137895.4])
        local = row.pop("tileXY")
        self.assertEqual(row, self.record)
        self.assertEqual(local, [189.4, 199.4])
        origin = world_grid.tile_bounds(1, -9)[:2]
        world = [a + b for a, b in zip(local, origin)]
        self.assertLess(math.dist(world, row["worldXY"]), 0.01)

        # Internal tolerance against the published promenade, not survey accuracy.
        edges = json.loads((config.WEB_ASSETS_DIR / "props.json").read_bytes())[
            "rambla"
        ]["edge"]
        start = [world[0] - 580350, world[1] - 6137950]
        distance = min(
            segment_distance(start, a, b)
            for edge in edges
            for a, b in itertools.pairwise(edge)
        )
        self.assertLess(distance, 0.05)

    def test_halo_and_repeated_visits(self):
        tiles = {t["id"]: t for t in self.tiles}
        north, owner = tiles["x1_y-8"], tiles["x1_y-9"]
        x, y = self.record["worldXY"]
        west, south, east, top = north["processingBounds"]
        self.assertTrue(west <= x < east and south <= y < top)
        export_beach_access(self.record, [north], self.out)
        self.assertEqual(json.loads(self.out.read_bytes()), [])
        export_beach_access(self.record, [north, owner, north, owner], self.out)
        self.assertEqual(len(json.loads(self.out.read_bytes())), 1)

    def test_reject_invalid_records_before_writing(self):
        for key, value in (
            ("owner", "x1_y-8"),
            ("id", ""),
            ("crs", "EPSG:4326"),
            ("worldXY", [580446, 6137895.4]),
            ("direction", [0, 0]),
            ("widthM", -1),
            ("runM", math.nan),
            ("source", {}),
        ):
            with self.subTest(key=key), self.assertRaises(ValueError):
                export_beach_access({**self.record, key: value}, self.tiles, self.out)
        self.assertFalse(self.out.exists())

    def assert_rejected(self, record, reason=None):
        before = self.out.read_bytes()
        with self.assertRaisesRegex(ValueError, reason or "."):
            export_beach_access(record, self.tiles, self.out)
        self.assertEqual(self.out.read_bytes(), before)

    def test_strict_fields_and_provenance_preserve_existing_file(self):
        export_beach_access(self.record, self.tiles, self.out)
        source = self.record["source"]
        for key in self.record:
            with self.subTest(missing=key):
                self.assert_rejected({k: v for k, v in self.record.items() if k != key})
        for key in source:
            with self.subTest(missing_source=key):
                partial = {k: v for k, v in source.items() if k != key}
                self.assert_rejected({**self.record, "source": partial})
        for change in (
            {"heightM": 9},
            {"source": []},
            {"worldXY": [True, 1]},
            {"widthM": True},
            {"runM": "7.4"},
            {"direction": [0, 1]},
            {"tileXY": [0, 0]},
        ):
            with self.subTest(change=change):
                self.assert_rejected({**self.record, **change})
        for change in (
            {"heightM": 9},
            {"path": 1},
            {"path": "../beach.js"},
            {"path": ""},
            {"revision": True},
            {"revision": "z" * 40},
            {"revision": "abc"},
            {"basis": []},
            {"basis": "  "},
            {"buceoXY": [1, None]},
        ):
            with self.subTest(source=change):
                self.assert_rejected({**self.record, "source": {**source, **change}})

    def test_checkout_constants_and_signed_direction(self):
        export_beach_access(self.record, self.tiles, self.out)
        # Perturb one literal at a time. The reversed vector retains its length.
        reverse = [-v for v in self.record["direction"]]
        self.assert_rejected({**self.record, "direction": reverse}, "constant DIR")
        source = self.record["source"]
        shifted = [source["buceoXY"][0] + 0.001, source["buceoXY"][1]]
        self.assert_rejected(
            {**self.record, "source": {**source, "buceoXY": shifted}}, "constant START"
        )
        for name, key in (
            ("WIDTH", "widthM"),
            ("PATH", "pathM"),
            ("RUN", "runM"),
            ("RISE", "nominalRiseM"),
        ):
            with self.subTest(name=name):
                self.assert_rejected(
                    {**self.record, key: self.record[key] + 0.01}, f"constant {name}"
                )

    def test_write_failure_preserves_existing_file(self):
        export_beach_access(self.record, self.tiles, self.out)
        before = self.out.read_bytes()
        with (
            patch.object(Path, "replace", side_effect=OSError),
            self.assertRaises(OSError),
        ):
            export_beach_access(self.record, [], self.out)
        self.assertEqual(self.out.read_bytes(), before)
        self.assertEqual(list(self.out.parent.iterdir()), [self.out])
