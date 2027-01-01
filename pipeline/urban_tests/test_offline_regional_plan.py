"""Synthetic planning only. Never stage these sheets or certify municipal coverage."""

import json
import unittest
from contextlib import redirect_stdout
from importlib import import_module
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import Mock, patch

import lidar_catalog as lc
import regional_batch
import regional_source_pool as pool
from regional_batch import select_region
from regional_municipal_sources import checked
from regional_world import digest, encoded
from test_lidar_catalog import feature, page

# Keep native modules loaded when patch.dict restores the import cache.
import_module("shapely.geometry")
# The campaign import pulls in Mapillary/Pillow, absent from the urban CI job.
# Isolate only the unused campaign hook. Exercise the real halo computation.
with patch.dict(
    "sys.modules",
    regional_campaign=SimpleNamespace(
        seal=Mock(side_effect=AssertionError("Offline planning cannot seal a campaign"))
    ),
):
    from regional_territory import lidar_evidence

# Fixed EPSG:5382 envelopes. A and B meet on the Centro / Centro Este seam.
EXPECTED = {
    "buceo": {"x0_y-9": ["C"], "x1_y-9": ["C"]},
    "centro": {
        "x-25_y-12": ["A"],
        "x-25_y-11": ["A"],
        "x-24_y-12": ["A", "B"],
        "x-24_y-11": ["A", "B"],
    },
    "centro-east": {"x-23_y-12": ["A", "B"], "x-23_y-11": ["A", "B"]},
}


def synthetic_pages(west=579900):
    a = feature(
        "A", [573500, 6136800, 574112, 6137600], "https://fixture.invalid/A.laz"
    )
    b = feature(
        "B", [574112, 6136800, 574500, 6137600], "https://fixture.invalid/B.laz"
    )
    c = feature("C", [west, 6137600, 580600, 6138050], "https://fixture.invalid/C.laz")
    return {0: page([a, b], 3), 2: page([c], 3)}


class OfflineRegionalPlan(unittest.TestCase):
    def setUp(self):
        for target in (
            "socket.getaddrinfo",
            "socket.socket.connect",
            "lidar_catalog.urlopen",
        ):
            self.enterContext(
                patch(target, side_effect=AssertionError("Offline fixture"))
            )
        self.pages = synthetic_pages()

    def plan(self, catalog, region):
        selection = select_region(region)
        plan = lc.source_plan(catalog, indices=selection["indices"])
        self.assertEqual(plan["grid"]["processingHaloMeters"], 60)
        self.assertEqual(plan["coverage"], "sheet-envelope-overlap-only")
        tiles = plan["tiles"]
        # Pin the actual EPSG:5382 extents independently of the planner's metadata.
        for tile in tiles:
            i, j = tile["index"]
            self.assertEqual(tile["id"], f"x{i}_y{j}")
            x, y = 580000 + 256 * i, 6140000 + 256 * j
            self.assertEqual(tile["bounds"], [x, y, x + 256, y + 256])
            self.assertEqual(
                tile["processingBounds"], [x - 60, y - 60, x + 256 + 60, y + 256 + 60]
            )
        self.assertEqual(len(tiles), len(EXPECTED[region]))
        self.assertEqual({t["id"]: t["sourceSheets"] for t in tiles}, EXPECTED[region])
        # lidar_evidence recomputes sourceSheets. Check the original planner above.
        lidar_evidence(
            tiles, [dict(s, available=bool(s["url"])) for s in catalog["sheets"]]
        )
        self.assertEqual({t["id"]: t["sourceSheets"] for t in tiles}, EXPECTED[region])
        return {t["id"]: (t["status"], t["lidar"]) for t in tiles}

    def test_all_eight_halos(self):
        # Synthetic v1, pinned input pages only. No municipal freshness claim.
        self.assertEqual(
            digest(encoded(self.pages)),
            "0888899adbdc4ecdeacdfdfb4dba733249f3d0f5178ef408c844815f703c5b84",
        )
        catalog = lc.fetch_catalog(self.pages.__getitem__)
        self.assertEqual(catalog["crs"], "EPSG:5382")
        self.assertEqual(catalog["schemaVersion"], 1)
        self.assertEqual(catalog["source"], "mapstore-tematicas:fa_sig_lidar2024_v4")
        self.assertEqual(catalog["sheetCount"], 3)
        self.assertEqual([s["id"] for s in catalog["sheets"]], ["A", "B", "C"])
        self.assertEqual(
            [s["url"] for s in catalog["sheets"]],
            [f"https://fixture.invalid/{key}.laz" for key in ("A", "B", "C")],
        )
        for region in EXPECTED:
            with self.subTest(region=region):
                self.assertEqual(
                    set(self.plan(catalog, region).values()),
                    {("sources-planned", "envelope-covered")},
                )

    def test_one_serialized_catalog_for_all_region_commands(self):
        # Exercise the existing --catalog handoff, not a substitute for live WFS.
        fetch = Mock(side_effect=lambda start: checked(self.pages[start]))
        catalog = lc.fetch_catalog(fetch)
        self.assertEqual([c.args for c in fetch.call_args_list], [(0,), (2,)])
        epoch = digest(encoded(catalog))
        keys = {}
        with TemporaryDirectory() as tmp, redirect_stdout(StringIO()):
            path = Path(tmp) / "catalog.json"
            lc.write_json(path, catalog)
            for region, expected in EXPECTED.items():
                out = Path(tmp) / f"{region}.json"
                args = [
                    "regional_batch.py",
                    "plan",
                    "--region",
                    region,
                    "--catalog",
                    str(path),
                    "--out",
                    str(out),
                ]
                with (
                    patch("sys.argv", args),
                    patch.object(
                        lc,
                        "fetch_catalog",
                        side_effect=AssertionError("Unexpected refetch"),
                    ),
                ):
                    regional_batch.main()
                self.assertEqual(digest(encoded(lc.read_catalog(path))), epoch)
                plan = json.loads(out.read_bytes())
                self.assertEqual(plan["region"]["id"], region)
                self.assertEqual(plan["coverage"], "sheet-envelope-overlap-only")
                self.assertCountEqual([t["id"] for t in plan["tiles"]], expected.keys())
                self.assertEqual(
                    {t["id"]: t["sourceSheets"] for t in plan["tiles"]}, expected
                )
                self.assertTrue(
                    all(t["status"] == "sources-planned" for t in plan["tiles"])
                )
                # Two workers selecting a shared sheet must compute the same
                # descriptor key, including URL, bounds, filename and epoch.
                batch = {"batches": [{"params": {"epoch": epoch}}]}
                jobs = pool.jobs(batch, plan["sources"])
                self.assertEqual(
                    [j["id"] for j in jobs], sorted(set().union(*expected.values()))
                )
                for job in jobs:
                    sheet = job["sheet"]
                    original = next(
                        s for s in catalog["sheets"] if s["id"] == job["id"]
                    )
                    self.assertEqual(
                        sheet, dict(original, filename=lc.filename(job["id"]))
                    )
                    self.assertEqual(keys.setdefault(job["id"], job["key"]), job["key"])
            self.assertEqual(len(keys), 3)
            # A matching HOJA alone cannot authorize a cached file.
            original = jobs[0]["sheet"]
            sid = original["id"]
            west, south, east, north = original["bounds"]
            for field, value in (
                ("url", "https://fixture.invalid/changed.laz"),
                ("bounds", [west + 1, south, east, north]),
                ("filename", "changed.laz"),
            ):
                with self.subTest(field=field):
                    changed = {**original, field: value}
                    self.assertNotEqual(
                        pool.jobs(batch, [changed])[0]["key"], keys[sid]
                    )
            other = {"batches": [{"params": {"epoch": "another-snapshot"}}]}
            self.assertNotEqual(pool.jobs(other, [original])[0]["key"], keys[sid])

    def test_second_page_integrity(self):
        a = self.pages[0]["features"][0]
        for reason, last in (
            ("CRS", dict(self.pages[2], crs={"properties": {"name": "EPSG:4326"}})),
            ("count changed", dict(self.pages[2], numberMatched=4)),
            ("Repeated", page([a], 3)),
            ("ended before", page([], 3)),
        ):
            with (
                self.subTest(reason=reason),
                self.assertRaisesRegex(ValueError, reason),
            ):
                lc.fetch_catalog({0: self.pages[0], 2: last}.__getitem__)

    def test_missing_url(self):
        self.pages[2]["features"][0]["properties"]["enlace_lid"] = None
        result = self.plan(lc.fetch_catalog(self.pages.__getitem__), "buceo")
        self.assertEqual(
            set(result.values()), {("source-url-missing", "source-url-missing")}
        )

    def test_planned_core_can_still_lack_western_halo(self):
        # The core starts at E580000. Leave only its western 60 m halo uncovered.
        pages = synthetic_pages(west=580000)
        result = self.plan(lc.fetch_catalog(pages.__getitem__), "buceo")
        self.assertEqual(result["x0_y-9"], ("sources-planned", "partial-envelope"))
        self.assertEqual(result["x1_y-9"], ("sources-planned", "envelope-covered"))
