"""Offline regression tests: no LAZ downloads, GIS packages or municipal access."""
import io
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import lidar_catalog as lc
import world_grid as grid


def feature(sheet, bounds, url="https://example.com/sheet.laz"):
    w, s, e, n = bounds
    return {"properties": {"HOJA": sheet, "enlace_lid": url},
            "geometry": {"type": "Polygon", "coordinates": [
                [[w, s], [e, s], [e, n], [w, n], [w, s]]] }}


def page(features, total="unknown"):
    return {"type": "FeatureCollection", "numberMatched": total,
            "numberReturned": len(features), "features": features,
            "crs": {"properties": {"name": "urn:ogc:def:crs:EPSG::5382"}}}


X, Y = grid.ANCHOR
A = feature("A", [X-100, Y-100, X+256, Y+500])
B = feature("B", [X+256, Y-100, X+600, Y+500])
C = feature("C", [X+2000, Y, X+2500, Y+500])


def catalog(*features):
    return lc.fetch_catalog(lambda _: page(list(features), len(features)))


def fake_laz():
    header = bytearray(227)
    header[:4] = b"LASF"
    struct.pack_into("<HI", header, 94, 227, 227)
    return bytes(header) + b"fake-point-data"


class Response(io.BytesIO):
    def __init__(self, content, length=None):
        super().__init__(content)
        self.headers = {} if length is None else {"Content-Length": str(length)}


class CatalogTests(unittest.TestCase):
    def test_catalog_query_unclipped_and_crs_explicit(self):
        params = parse_qs(urlsplit(lc.page_url(250)).query)
        self.assertNotIn("bbox", params)
        self.assertEqual(params["startIndex"], ["250"])
        self.assertEqual(params["srsName"], [grid.GRID["crs"]])

    def test_pagination_with_server_cap(self):
        starts = []
        def fetch(start):
            starts.append(start)
            return page([A, B, C][start:start+1], 3)
        result = lc.fetch_catalog(fetch)
        self.assertEqual(starts, [0, 1, 2])
        self.assertEqual(result["sheetCount"], 3)

    def test_unknown_count_needs_empty_page(self):
        def fetch(start):
            return page([A, B][start:start+1])
        self.assertEqual(lc.fetch_catalog(fetch)["sheetCount"], 2)

    def test_repeated_page_and_truncation_fail(self):
        with self.assertRaisesRegex(ValueError, "Repeated"):
            lc.fetch_catalog(lambda _: page([A], 2))
        with self.assertRaisesRegex(ValueError, "ended before"):
            lc.fetch_catalog(lambda start: page([A] if start == 0 else [], 2))

    def test_crs_and_unsafe_id_rejected(self):
        wrong = page([A], 1)
        wrong["crs"]["properties"]["name"] = "EPSG:4326"
        with self.assertRaisesRegex(ValueError, "CRS"):
            lc.fetch_catalog(lambda _: wrong)
        with self.assertRaisesRegex(ValueError, "sheet ID"):
            catalog(feature("../escape", [X, Y, X+1, Y+1]))

    def test_atomic_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "nested" / "catalog.json"
            lc.write_json(path, catalog(A, B))
            self.assertEqual(lc.read_catalog(path), catalog(A, B))
            with self.assertRaises(ValueError):
                lc.write_json(path, {"bad": float("nan")})
            self.assertEqual(lc.read_catalog(path), catalog(A, B))

    def test_adjacent_tiles_include_halo_and_deduplicate(self):
        plan = lc.source_plan(catalog(A, B, C), indices=[(0, 0), (1, 0), (0, 0)])
        self.assertEqual([t["id"] for t in plan["tiles"]], ["x0_y0", "x1_y0"])
        self.assertEqual([t["sourceSheets"] for t in plan["tiles"]], [["A", "B"], ["A", "B"]])
        self.assertEqual([s["id"] for s in plan["sources"]], ["A", "B"])
        self.assertEqual(plan["tiles"][0]["processingBounds"][2], X+256+60)

    def test_bbox_uses_full_game_sector_not_only_requested_sliver(self):
        plan = lc.source_plan(catalog(A, B), bbox=[X+1, Y+1, X+10, Y+10])
        self.assertEqual(plan["tiles"][0]["sourceSheets"], ["A", "B"])

    def test_unavailable_and_uncovered_are_not_staged(self):
        bad = feature("U", [X, Y, X+256, Y+256], None)
        plan = lc.source_plan(catalog(bad), indices=[(0, 0), (5, 5)])
        self.assertEqual([t["status"] for t in plan["tiles"]], ["source-url-missing", "no-index-overlap"])
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                lc.stage(plan, Path(tmp))

    def test_legacy_cache_rejected(self):
        with self.assertRaisesRegex(ValueError, "separate cache"):
            lc.stage(lc.source_plan(catalog(A), indices=[(0, 0)]), lc.config.LIDAR_DIR)


class CacheTests(unittest.TestCase):
    def test_valid_download_and_reuse(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "test.laz"
            sheet = lc.sheet_record(A)
            content = fake_laz()
            self.assertEqual(lc.download(sheet, dest, lambda *a, **k:
                                         Response(content, len(content))), "downloaded")
            self.assertTrue(lc.plausible_laz(dest))
            def forbidden(*args, **kwargs):
                self.fail("Cache hit must not open network")
            self.assertEqual(lc.download(sheet, dest, forbidden), "cached")
            self.assertEqual(dest.read_bytes(), content)

    def test_truncated_or_html_not_published(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "test.laz"
            for content, length in [(fake_laz(), 9999), (b"<html>error</html>", None)]:
                with self.assertRaises(ValueError):
                    lc.download(lc.sheet_record(A), dest, lambda *a, **k:
                                Response(content, length))
                self.assertFalse(dest.exists())
                self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_invalid_old_cache_replaced(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "test.laz"
            dest.write_bytes(b"bad")
            self.assertEqual(lc.download(lc.sheet_record(A), dest,
                                         lambda *a, **k: Response(fake_laz())), "downloaded")

    def test_stage_downloads_each_sheet_once(self):
        plan = lc.source_plan(catalog(A, B), indices=[(0, 0), (1, 0)])
        with tempfile.TemporaryDirectory() as tmp, patch.object(lc, "download", return_value="cached") as d:
            result = lc.stage(plan, Path(tmp))
            self.assertEqual(d.call_count, 2)
            self.assertEqual([t["status"] for t in result["tiles"]], ["inputs-staged", "inputs-staged"])


if __name__ == "__main__":
    unittest.main()
