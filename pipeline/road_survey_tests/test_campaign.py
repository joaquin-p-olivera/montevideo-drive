"""Regional campaign integrity, partial recovery and rendering handoff."""
import gzip
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import laspy
import numpy as np
from pyproj import CRS
import shapely as geo

import regional_road_raster as raster
import regional_road_survey as survey
from regional_road_campaign import Campaign
from regional_road_paint import Ortho
from regional_road_review import correlate, flag_overlaps, unpack
from regional_world import digest, encoded, index_of, read
from world_grid import GRID, tile_bounds, tile_id


def signed(path, data):
    data["revision"] = digest(encoded({k: v for k, v in data.items() if k != "revision"}))
    path.write_bytes(encoded(data))


def observations(ids, catalog, scratch, cache):
    for sid in ids:
        bounds = tile_bounds(*index_of(sid))
        sheets = {"one": catalog.get("test", "a"*64)}
        key = digest(encoded(dict(tile=sid, sheets=sheets)))
        yield sid, Ortho(tuple(bounds), np.zeros((16, 16, 3), np.uint8), key), sheets


class CampaignTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        streets = self.root/"streets"
        streets.mkdir()
        tiles = []
        for i in range(3):
            sid = tile_id(i, 0)
            bounds = tile_bounds(i, 0)
            tile = dict(id=sid, bounds=bounds, axes=[], nodes=[], road=geo.geometry.mapping(geo.box(*bounds)))
            raw = encoded(tile)
            (streets/(sid+".json")).write_bytes(raw)
            tiles.append(dict(id=sid, sha256=digest(raw)))
        signed(streets/"streets.json", dict(kind="street-context-review", schemaVersion=1,
            crs=GRID["crs"], inspectionOnly=True, directionHash="test", attribution="fixture", tiles=tiles))
        self.base = self.root/"base"
        survey.run(streets, self.base)
        self.args = (streets, self.base, self.root/"state")

    def test_resume_after_failure_and_replay(self):
        def partial(*args):
            yield next(observations(*args))
            raise OSError("interrupted")
        with patch.object(raster, "rasters", partial), self.assertRaisesRegex(OSError, "interrupted"):
            Campaign(*self.args).advance({})
        resumed = Campaign(*self.args)
        self.assertEqual(resumed.pending, {"x1_y0", "x2_y0"})
        before = (self.args[2]/"x0_y0.json").read_bytes()
        with patch.object(raster, "rasters", side_effect=observations) as task, \
                patch("lidar_catalog.source_plan", return_value={"tiles": []}):
            resumed.advance({}, limit=1)
            self.assertEqual(task.call_args.args[0], ["x1_y0"])
            resumed.advance({})
        self.assertEqual(before, (self.args[2]/"x0_y0.json").read_bytes())
        self.assertFalse(resumed.pending)
        a = resumed.publish(self.root/"a")
        b = Campaign(*self.args).publish(self.root/"b")
        self.assertEqual(a, b)
        self.assertEqual(a["newSectors"], 3)
        archive = self.root/"a/review.json.gz"
        self.assertEqual(archive.read_bytes(), (self.root/"b/review.json.gz").read_bytes())
        info = unpack(archive, self.root/"pe")
        self.assertTrue(info["inspectionOnly"])
        self.assertEqual(len(info["tiles"]), 3)
        with gzip.open(archive, "rt") as f:
            changed = json.load(f)
        changed["tiles"][0]["origin"][0] += 10
        archive.write_bytes(gzip.compress(encoded(changed)))
        with self.assertRaisesRegex(ValueError, "Invalid road review"):
            unpack(archive, self.root/"bad")

    def test_changed_sheet_or_receipt_cannot_extend_campaign(self):
        c = Campaign(*self.args)
        c.observe(*next(observations(["x0_y0"], {}, None, None)))
        with self.assertRaisesRegex(ValueError, "Sheet changed"):
            c.observe(*next(observations(["x1_y0"], {"test": "b"*64}, None, None)))
        self.assertFalse((self.args[2]/"x1_y0.json").exists())
        p = self.args[2]/"x0_y0.json"
        record = read(p)
        record["tile"]["id"] = "x1_y0"
        p.write_bytes(encoded(record))
        with self.assertRaisesRegex(ValueError, "revision"):
            Campaign(*self.args)

    def test_seed_is_immutable_and_owns_its_observations(self):
        path = self.base/"x0_y0.json"
        row = read(path)
        row["image"] = "previous-campaign"
        raw = encoded(row)
        path.write_bytes(raw)
        seed = read(self.base/"survey.json")
        seed["tiles"][0]["sha256"] = digest(raw)
        signed(self.base/"survey.json", seed)
        campaign = Campaign(*self.args)
        self.assertNotIn("x0_y0", campaign.pending)
        report = campaign.publish(self.root/"report")
        self.assertEqual((self.root/"report/x0_y0.json").read_bytes(), raw)
        self.assertEqual(report["inheritedSectors"], 1)
        self.assertEqual(len(report["pending"]), 2)
        with self.assertRaisesRegex(ValueError, "already surveyed"):
            campaign.observe(*next(observations(["x0_y0"], {}, None, None)))
        path.write_bytes(b"corrupt")
        with self.assertRaisesRegex(ValueError, "Corrupt sector"):
            Campaign(*self.args)

    def test_raster_read_once_across_shared_seam(self):
        w, s = tile_bounds(1, 0)[:2]
        path = self.root/"sheet.laz"
        data = laspy.create(point_format=3, file_version="1.2")
        data.header.add_crs(CRS.from_epsg(5382))
        data.x = np.array([w-1., w-1., w+1., w+1.])
        data.y = np.full(4, s+2.)
        data.z = np.array([1., 2., 3., 4.])
        data.red = np.array([10, 20, 30, 40])*256
        data.classification = np.array([2, 2, 2, 7])
        data.write(path)
        plan = dict(sources=[dict(id="one", filename=path.name)],
                    tiles=[dict(id=tile_id(i, 0), status="sources-planned", sourceSheets=["one"]) for i in range(2)])
        with patch("lidar_catalog.source_plan", return_value=plan), \
                patch.object(raster, "sheet_pixels", wraps=raster.sheet_pixels) as decode:
            rows = list(raster.rasters(["x0_y0", "x1_y0"], {}, self.root, self.root))
        self.assertEqual(decode.call_count, 1)
        self.assertEqual(len(rows), 2)
        self.assertTrue(path.exists())
        for sid, image, sheets in rows:
            rgb, valid = image.sample(np.array([[w-1, s+2], [w+1, s+2], [w+4, s+2]]))
            self.assertEqual(rgb[:, 0].tolist(), [20, 30, 0])
            self.assertEqual(valid.tolist(), [True, True, False])

    def test_mutual_matches_and_conflicts(self):
        nodes = [dict(osmId=i, kind="stop", worldXY=[x, 0]) for i, x in enumerate((256, 300, 400))]
        features = [dict(id=str(x), worldXY=[x, 0], kind="stop") for x in (255, 302, 303)]
        features.append(dict(id="other", worldXY=[401, 0], kind="give_way"))
        features.append(dict(id="warning", worldXY=[255, 0], kind="traffic_sign"))
        correlate(features, nodes)
        self.assertEqual([r["agreement"] for r in features],
                         ["same-class", "ambiguous", "ambiguous", "review-stop-or-yield", "context"])
        self.assertEqual(nodes[0]["mapillaryId"], "255")
        self.assertNotIn("mapillaryId", nodes[1])

    def test_overlapping_observations_are_flagged_but_intersections_are_distinct(self):
        lines = [dict(color="white", source=["axis", i], pathXY=xy)
                 for i, xy in enumerate(([[0, 0], [6, 0]], [[7, .1], [1, .1]], [[2, -3], [2, 3]]))]
        flag_overlaps([dict(id="x0_y0", paint=lines)])
        self.assertEqual(lines[0]["reviewWith"], [lines[1]["id"]])
        self.assertEqual(lines[1]["reviewWith"], [lines[0]["id"]])
        self.assertNotIn("reviewWith", lines[2])

    def test_two_workers_cannot_replace_a_completed_checkpoint(self):
        first, second = Campaign(*self.args), Campaign(*self.args)
        first.observe(*next(observations(["x0_y0"], {}, None, None)))
        with self.assertRaises(FileExistsError):
            second.observe(*next(observations(["x0_y0"], {"test": "b"*64}, None, None)))
        self.assertIn("x0_y0", second.pending)
        self.assertEqual(Campaign(*self.args).sheets, first.sheets)

    def test_warning_is_context_only_and_can_be_across_the_seam(self):
        from regional_road_review import link_probes
        warning = dict(value="warning--pedestrians-crossing--g4", id="11", worldXY=[256, 4])
        probe = dict(source=["crossings", "one"], worldXY=[250, 4], result="inconclusive")
        link_probes([dict(signs=[warning], controls=[], probes=[]),
                     dict(signs=[], controls=[], probes=[probe])])
        self.assertEqual(probe["nearbyWarnings"], ["11"])
        self.assertEqual(probe["result"], "inconclusive")
        self.assertNotIn("controlFeature", probe)

    def test_unavailable_sheet_does_not_strand_other_sectors(self):
        plan = dict(sources=[dict(id="A"), dict(id="B")],
                    tiles=[dict(id=tile_id(i, 0), status="sources-planned", sourceSheets=[key])
                           for i, key in enumerate(("A", "B"))])

        def download(source, cache, temp):
            if source["id"] == "A":
                raise OSError("offline")
            return self.root/"mock", "sha"

        with patch("lidar_catalog.source_plan", return_value=plan), \
                patch.object(raster, "acquire", side_effect=download), \
                patch.object(raster, "sheet_pixels", return_value=(0, 0, np.zeros((1, 1), np.uint64))):
            it = raster.stream(["x0_y0", "x1_y0"], {}, self.root)
            self.assertEqual(next(it)[0], "x1_y0")
            with self.assertRaisesRegex(RuntimeError, "Missing municipal sheets"):
                next(it)
