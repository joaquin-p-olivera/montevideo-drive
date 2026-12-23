"""Offline municipal monitoring contracts."""
from copy import deepcopy
from io import BytesIO
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch

from shapely.geometry import box, mapping

import regional_municipal as monitor
import regional_municipal_sources as sources
from regional_world import encoded, read

IDS = ["x0_y0", "x1_y0", "x2_y0", "x3_y0"]
COVERAGE = sources.Coverage(IDS)
URL = "https://imnube.montevideo.gub.uy/share/s/example/content/test.laz"


def feature(name, x, **props):
    return dict(id=name, geometry=dict(type="Point", coordinates=[580000+x, 6140100]), properties=props)


def inventory(*trees):
    data = {k: {} for k in sources.SOURCES}
    data["trees"] = dict(sources.records("trees", trees, COVERAGE))
    return data


def compare(data, prior=None):
    return monitor.compare(IDS, "header", data, prior)


def response(data, total=512, partial=True):
    body = BytesIO(data)
    body.headers = {"Content-Length": str(total), "Content-Range": f"bytes 0-374/{total}"}
    body.status = 206 if partial else 200
    return lambda *args, **kwargs: body


class Sources(unittest.TestCase):
    def test_pilot(self):
        self.assertEqual(len(monitor.scope()), 304)
        self.assertEqual(set(sources.FIELDS), set(sources.VECTORS | sources.PLANNING))
        self.assertEqual(set(monitor.STAGES), set(sources.SOURCES))
        with self.assertRaises(ValueError):
            monitor.scope(tiles=["x0_y0"]*2)

    def test_inconsistent_or_truncated_data(self):
        for page in ({}, dict(numberMatched="unknown"), dict(numberMatched=1, totalFeatures=0)):
            with self.assertRaises(ValueError):
                sources.checked(page)
        base = dict(type="FeatureCollection", crs={"properties": {"name": "EPSG:5382"}},
                    numberMatched=2, features=[feature("a", 150)])
        for pages in ([base, dict(base, features=[])], [base, base],
                      [dict(base, numberReturned=0)], [dict(base, crs={})]):
            with patch.object(sources.wfs, "get_page", side_effect=pages), self.assertRaises(ValueError):
                sources.fetch("trees", [580000, 6140000, 580256, 6140256])

    def test_keyless_permits_and_private_fields(self):
        rows = [feature(str(i), 120, gid=7, padron=12, dsc_destino=k, constructora="Private")
                for i, k in enumerate(["commercial", "residential", "commercial"])]
        def permits(features):
            return dict(sources.records("permits", features, COVERAGE))
        expected = permits(rows)
        rows[0]["id"] = "different-on-next-request"
        rows[1]["properties"]["constructora"] = "Another"
        self.assertEqual(expected, permits(rows[::-1]))
        self.assertEqual(len(expected), 1)
        self.assertNotIn(b"Private", encoded(expected))
        self.assertNotEqual(expected, permits(rows[:-1]))

    def test_split_keyless_window_and_deduplicate(self):
        def fetch(key, bounds):
            if bounds[2]-bounds[0] > 640:
                raise sources.SplitWindow
            return [feature("ephemeral", 500, GID=7)]
        self.assertEqual(len(sources.vector_layer("containers", COVERAGE, fetch)), 1)
        with self.assertRaises(ValueError):
            sources.vector_layer("permits", COVERAGE, lambda *_: self.fail_split())

    @staticmethod
    def fail_split():
        raise sources.SplitWindow

    def test_planning_edits_only_invalidate_changed_cores(self):
        def zone(end):
            def fetch(*_):
                return [dict(geometry=mapping(box(579999, 6139900, 580000+end, 6140500)),
                             properties=dict(categoria="urban"))]
            data = inventory()
            data["zoning"] = sources.planning_layer("zoning", COVERAGE, fetch)
            return data
        snapshot = compare(zone(500))[0]
        _, report, queue = compare(zone(475), snapshot)
        self.assertEqual(report["totals"], {"modified": 1})
        self.assertEqual(queue["sectors"], 1)
        self.assertEqual(queue["batches"][0][0]["id"], "x1_y0")

    def test_overlap_conflict(self):
        coverage = sources.Coverage(["x3_y0", "x4_y0"])
        with self.assertRaisesRegex(ValueError, "inconsistent"):
            sources.vector_layer("trees", coverage, lambda k, b: [feature("tree", 1024, altura=b[0])])

    def test_half_open_point_ownership_and_wrong_coordinates(self):
        row = next(iter(inventory(feature("a", 256))["trees"].values()))
        self.assertEqual(row["direct"], ["x1_y0"])
        self.assertEqual(row["context"], ["x0_y0"])
        with self.assertRaises(ValueError):
            inventory(feature("a", -580000))

    def test_polygon_winding_and_missing_geometry(self):
        row = dict(id="a", geometry=mapping(box(580000, 6140000, 580100, 6140100)), properties={})
        expected = list(sources.records("parcels", [row], COVERAGE))
        row["geometry"] = mapping(box(580000, 6140000, 580100, 6140100, ccw=False))
        self.assertEqual(expected, list(sources.records("parcels", [row], COVERAGE)))
        with self.assertRaises(ValueError):
            list(sources.records("trees", [dict(row, geometry=None)], COVERAGE))

    def test_laz_checks(self):
        header = bytearray(b"LASF" + bytes(371))
        struct.pack_into("<HI", header, 94, 227, 375)
        signature = sources.probe(URL, "header", response(header))
        self.assertNotEqual(signature, sources.probe(URL, "header", response(header, 513)))
        a, b = [sources.probe(URL, "full", response(header+v*137, partial=False)) for v in (b"a", b"b")]
        self.assertNotEqual(a, b)
        with self.assertRaises(ValueError):
            sources.probe(URL, "full", response(header, partial=False))
        for opener in [response(header[:-1]), response(header, partial=False), response(bytes(375))]:
            with self.assertRaises(ValueError):
                sources.probe(URL, "header", opener)
        with self.assertRaises(ValueError):
            sources.probe("https://example.com/test.laz", "header", response(header))

    def test_lidar_halo_and_replacement(self):
        sheet = dict(id="test", url=URL, bounds=[580050, 6140000, 580200, 6140200])
        catalog = dict(sheetCount=1, sheets=[sheet])
        def scan(mark):
            rows = inventory()
            rows["lidar"] = sources.lidar_layer(sources.Coverage(IDS[:2]), "header", catalog,
                                                   lambda *_: {"sha256": mark, "bytes": 512})
            return rows
        snapshot = compare(scan("original"))[0]
        _, report, queue = compare(scan("replacement"), snapshot)
        self.assertEqual(report["changes"][0]["fields"], ["sha256"])
        self.assertEqual((queue["sectors"], queue["contextOnly"]), (2, 1))
        self.assertIn("terrain", queue["batches"][0][1]["stages"])
        sheet["url"] = None
        with self.assertRaises(ValueError):
            scan("missing")


class Changes(unittest.TestCase):
    def test_repeat_stable_and_no_raw_records(self):
        rows = [feature("confidential", 100, altura=10, address="Private"), feature("b", 350)]
        snapshot, report, jobs = compare(inventory(*rows))
        self.assertTrue(report["baseline"])
        self.assertEqual(jobs["sectors"], 0)
        self.assertNotIn(b"confidential", encoded(snapshot))
        self.assertNotIn(b"Private", encoded(snapshot))
        rows[0]["properties"]["address"] = "redacted"
        repeat, report, _ = compare(inventory(*reversed(rows)), snapshot)
        self.assertEqual(snapshot, repeat)
        self.assertFalse(report["baseline"])
        self.assertEqual(report["changes"], [])

    def test_moved_with_halo_and_changed_properties(self):
        old = compare(inventory(feature("a", 230), feature("b", 880, altura=4)))[0]
        data = inventory(feature("a", 640), feature("b", 880, altura=5))
        _, report, jobs = compare(data, old)
        self.assertEqual(report["totals"], {"modified": 2})
        self.assertTrue(any(r["fields"] == ["attributes"] for r in report["changes"]))
        self.assertEqual((jobs["sectors"], jobs["contextOnly"]), (4, 1))
        self.assertEqual(jobs["batches"][0][1]["context"], ["trees"])
        self.assertEqual(jobs["batches"][0][2]["direct"], ["trees"])

    def test_missing_reappearing_and_confirmed_removal(self):
        original = inventory(feature("a", 128))
        snap = compare(original)[0]
        first, report, jobs = compare(inventory(), snap)
        self.assertEqual(report["pending"], {"trees": 1})
        self.assertEqual(jobs["sectors"], 0)
        self.assertEqual(compare(original, first)[0], snap)
        removed, report, jobs = compare(inventory(), first)
        self.assertEqual(report["totals"], {"removed": 1})
        self.assertEqual(jobs["sectors"], 1)
        self.assertEqual(compare(inventory(), removed)[1]["changes"], [])
        self.assertEqual(compare(original, removed)[1]["totals"], {"added": 1})

    def test_failed_read_or_incompatible_baseline_never_publishes(self):
        original = compare(inventory(feature("a", 128)))[0]
        damaged = deepcopy(original)
        damaged["layers"]["trees"].clear()
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)/"result"
            for ids, mode, prior in [(IDS, "full", original), (IDS[:1], "header", original),
                                     (IDS, "header", damaged)]:
                with self.assertRaises(ValueError):
                    monitor.run(out, ids, mode, prior, lambda *_: self.fail("Unexpected fetch"))
            with self.assertRaises(ValueError):
                monitor.run(out, IDS, previous=original, capture=lambda *_: {})
            with self.assertRaises(TimeoutError):
                monitor.run(out, IDS, previous=original, capture=self.unavailable)
            self.assertFalse(out.exists())
            monitor.run(out, IDS, previous=original, capture=lambda *_: inventory())
            self.assertEqual(read(out/"changes.json")["pending"], {"trees": 1})

    @staticmethod
    def unavailable(*args):
        raise TimeoutError

    def test_legacy_snapshot_bootstraps_only_the_ramp_survey(self):
        legacy = deepcopy(compare(inventory())[0])
        for field in ("fields", "sources", "layers"):
            del legacy[field]["accessibility"]
        legacy = monitor.seal(legacy["kind"], **{k: v for k, v in legacy.items()
                              if k not in ("revision", "kind", "crs", "schemaVersion")})
        current = inventory(feature("tree", 128))
        row = feature("segment", 80, NUM_RAM=2, RAMPAS=1, ID_VEREDA="s", FOTO_VER="private")
        current["accessibility"] = dict(sources.records("accessibility", [row], COVERAGE))
        baseline, report, _ = compare(current, legacy)
        self.assertEqual([i["layer"] for i in report["changes"]], ["trees"])
        self.assertNotIn("private", str(baseline))
        row["properties"]["NUM_RAM"] = 1
        current["accessibility"] = dict(sources.records("accessibility", [row], COVERAGE))
        _, changed, queue = compare(current, baseline)
        self.assertEqual(changed["changes"][0]["fields"], ["attributes"])
        self.assertEqual(queue["batches"][0][0]["direct"], ["accessibility"])

    def test_bounded_queue(self):
        record = dict(direct=monitor.scope(), context=[])
        jobs = monitor.queue(dict(revision="test", changes=[dict(layer=k, before=None, after=record)
                                                            for k in ("trees", "streets")]))
        self.assertEqual(jobs["sectors"], 304)
        self.assertEqual(len(jobs["batches"]), 26)
        self.assertLessEqual(max(map(len, jobs["batches"])), 12)
