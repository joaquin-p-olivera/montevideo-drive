"""Offline regression for the Solano beach access reference, independent of rendering."""

import itertools
import json
import math
import tempfile
import unittest
from pathlib import Path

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
        self.assertEqual(row["direction"], [0.491, -0.871])
        self.assertEqual(
            [row[k] for k in ("widthM", "pathM", "runM", "nominalRiseM")],
            [5.4, 8.6, 7.4, 0.17],
        )
        self.assertEqual(row["source"]["buceoXY"], [95.4, -54.6])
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
