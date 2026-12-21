"""Offline territory controls. No raw point clouds or network required."""
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest

import shapely as geo
from shapely.geometry import mapping

import regional_territory as planner
import regional_territory_sources as sources
import world_grid as grid
from regional_territory_report import export
from regional_world import digest, read


def cell(x, y=0):
    return dict(grid.plan(grid.tile_bounds(x,y))["tiles"][0], lidar="envelope-covered",
                zonesM2={"urban":1}, sourceSheets=[])


class TerritoryTests(unittest.TestCase):
    def test_clipped_cells_mixed_zones_and_island(self):
        x,y = grid.ANCHOR
        core = geo.box(*grid.tile_bounds(0,0))
        island = geo.box(x-32,y+4,x-16,y+9)
        land = core.union(island)
        # A 10 m conflict must count exactly once. No category covers the island.
        raw = dict(urban=geo.box(x,y,x+130,y+256), rural=geo.box(x+120,y,x+270,y+256))
        areas = planner.classify(land, raw)
        districts = SimpleNamespace(layers={"neighborhoods": (
            geo.STRtree([geo.box(x,y,x+100,y+256),geo.box(x+100,y,x+256,y+256)]),
            [dict(code="a"), dict(code="b")])})
        rows = list(planner.partition(land, areas, districts, raw))
        self.assertEqual([t["id"] for t in rows], ["x-1_y0","x0_y0"])
        self.assertEqual(rows[0]["zonesM2"], {"unclassified":80})
        self.assertEqual(rows[0]["neighborhoodsM2"], {})
        self.assertEqual(rows[1]["neighborhoodsM2"], {"a":25600,"b":39936})
        self.assertEqual(rows[1]["zonesM2"], {"conflict":2560,"urban":30720,"rural":32256})

    def test_invalid_polygon_cannot_silently_change_area(self):
        with self.assertRaises(ValueError):
            planner.polygon(mapping(geo.Polygon([(0,0),(2,2),(0,2),(2,0)])))

    def test_lidar_checks_union_halo_and_url(self):
        t = cell(-1)
        x,y,r,b = t["bounds"]
        sheets = [dict(id="a",bounds=[x-60,y-60,r,b+60],available=True),
                  dict(id="b",bounds=[r,y-60,r+60,b+60],available=True)]
        for subset, status in (([], "no-index-overlap"), (sheets[:1], "partial-envelope"),
                               (sheets,"envelope-covered"), ([sheets[0],dict(sheets[1],available=False)],
                                                           "source-url-missing")):
            tile = dict(t)
            planner.lidar_evidence([tile], subset)
            self.assertEqual(tile["lidar"], status)

    def test_queue_uses_edges_preserves_repairs_and_separates_unknowns(self):
        tiles = [cell(i) for i in (0,1,2,3,4,16,17)] + [cell(-1,1), cell(-1,-1)]
        tiles[3]["lidar"] = "partial-envelope"
        tiles[4]["evidence"] = {k:dict(areaM2=1,lengthM=0,features=1) for k in ("parcels","sidewalks","streets")}
        jobs = planner.prioritize(tiles, {"x0_y0":{}}, {(2,0)})
        self.assertEqual([t["status"] for t in tiles[:5]],
                         ["certified","survey","prior-repair","check-lidar","check-vectors"])
        self.assertEqual(tiles[4]["missing"], ["streets"])
        self.assertEqual(jobs[0]["targets"], ["x1_y0"])
        self.assertEqual(tiles[1]["edgeSteps"], 1)
        self.assertIsNone(tiles[-1]["edgeSteps"])
        self.assertEqual(len(jobs),4)

    def test_pinned_baseline_and_world_mismatch(self):
        index = read(planner.INDEX)
        self.assertEqual(len(planner.baseline(index, planner.WORLD)), 300)
        with self.assertRaises(ValueError):
            planner.baseline(index, "f"*64)
        index["tiles"].pop()
        with self.assertRaises(ValueError):
            planner.baseline(index, planner.WORLD)

    def test_reject_stale_or_conflicting_evidence(self):
        sample = read(sources.ROOT/"edge-survey.json")
        first = sample["tiles"][0]
        t = dict(cell(*first["index"]),sourceSheets=first["sourceSheets"])
        planner.survey_evidence([t], [sample,sample])
        for change in (dict(sourceSheets=[]),dict(index=[0,1]),dict(sourceStatus="no-index-overlap")):
            invalid = deepcopy(sample)
            invalid["tiles"][0].update(change)
            with self.assertRaises(ValueError):
                planner.survey_evidence([t], [invalid])
        changed = deepcopy(sample)
        changed["tiles"][0]["evidence"]["trees"]["features"] += 1
        with self.assertRaises(ValueError):
            planner.survey_evidence([t], [changed])

    def test_exports_keep_projected_data_out_of_geojson_coordinates(self):
        t = dict(cell(-1),status="survey",edgeSteps=None,areaM2=21,neighborhoodsM2={"1":21})
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            export(folder, dict(tiles=[t],neighborhoods={},test="</script><test>"))
            html = (folder/"index.html").read_text()
            self.assertNotIn("</script><test>", html)
            ring = read(folder/"sectors.geojson")["features"][0]["geometry"]["coordinates"][0]
            self.assertEqual(ring[0],ring[-1])
            self.assertTrue(-57 < ring[0][0] < -55 and -36 < ring[0][1] < -34)
            for name, sha in read(folder/"checksums.json").items():
                self.assertEqual(digest((folder/name).read_bytes()), sha)
