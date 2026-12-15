import unittest
from unittest.mock import patch

import numpy as np
from shapely import STRtree, box

import regional_mapillary as m


def observation(key, x, color=(1.1, 1., .9)):
    return {"id": key, "xy": (x, 0), "brick": .01, "chroma": color, "rel": 1., "samples": 12, "rotation": True}


class MapillaryTest(unittest.TestCase):
    def test_view_quality(self):
        a = dict(observation("1", 0), captured_at=1704067200000)
        for b in [observation("1", 5), observation("2", 1), observation("3", 3, (.5, 1., 1.5))]:
            self.assertIsNone(m.summarize([a, b]))
        row = m.summarize([a, a, observation("2", 4), observation("3", 8)])
        self.assertEqual(row["sources"][0], {"imageId":"1", "capturedDateUTC":"2024-01-01"})
        self.assertIsNone(row["sources"][1]["capturedDateUTC"])
        self.assertEqual((row["photos"], row["samples"], row["confidence"]), (3, 36, "higher"))

    def test_wall_and_building_export(self):
        poly = box(580300, 6137800, 580310, 6137810)
        segments = m.photos.walls([poly])
        seen = {0: [observation("1", 0), observation("2", 3)],
                1: [observation("3", 5), observation("4", 10), observation("5", 8)]}
        model = {"house": ({"parcel": "32"}, poly)}
        walls, rows = m.export_rows(["house"], segments, seen, model, STRtree([]), STRtree([poly]))
        self.assertEqual(len(set(w["wallId"] for w in walls)), 2)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["photos"], 3)
        matches = m.regional_facades.match_photos(model, m.regional_facades.observations({"buildings":rows}, [0,0]))
        self.assertIn("house", matches)
        self.assertNotIn(b"https", m.encoded(walls))

    def test_pagination_and_untrusted_hosts(self):
        with patch.object(m, "fetch", return_value={"data":[{"id":"12"},{"id":"a"}],
                                                    "paging":{"next":m.GRAPH+"images"}}) as fake:
            images, truncated = m.inventory([580300, 6137800, 580310, 6137810], "secret")
            self.assertTrue(truncated)
            self.assertEqual(list(images), ["12"])
            self.assertEqual(fake.call_count, 15)
        for url in ("http://graph.mapillary.com", "https://graph.mapillary.com.example.org", "https://localhost"):
            with self.assertRaises(ValueError):
                m.fetch(url, "secret")

    def test_spatial_selection(self):
        def item(x):
            return {"computed_geometry":{"coordinates":m.INVERSE.transform(x,6137800)}, "computed_compass_angle":0}
        images = {"1":item(580300), "2":item(580300.5), "3":item(580304), "4":item(570000),
                  "5":dict(item(580400), is_pano=True)}
        self.assertEqual(m.select(images, {"x1_y-9"}, 10), [images["1"], images["3"]])

    def test_projected_color_and_occlusion(self):
        camera = m.photos.Camera({"computed_geometry":{"coordinates":[0,0]}, "computed_compass_angle":0},
                                 (0,0), type("Flat", (), {"at":lambda self,x,y:0})(),
                                 m.Transformer.from_crs(5382,5382), 800,600)
        image = np.full((600,800,3), (172,148,135), dtype=np.uint8)
        image[:60] = [60,110,220]
        walls = [box(x, 20, x+5, 25) for x in (-8,-2,4)]
        def run(polygons):
            arrays = tuple(np.asarray(a) for a in zip(*m.photos.walls(polygons)))
            return m.measure(camera, image, (arrays, polygons, [9]*len(polygons),
                                             [0]*len(polygons), STRtree(polygons)))
        self.assertEqual(len(run(walls)), 3)
        self.assertFalse(run(walls+[box(-8,5,8,7)]))

    def test_frontage_requires_clear_path(self):
        segment = (0, np.array([0.,0.]), np.array([6.,0.]), np.array([0.,1.]))
        roads = STRtree([box(-5, 10, 12, 16)])
        self.assertEqual(m.frontage(segment, roads, STRtree([])), "likely-street")
        self.assertEqual(m.frontage(segment, roads, STRtree([box(-1,3,7,6)])), "unconfirmed")
        self.assertEqual(m.frontage(segment, STRtree([]), STRtree([])), "unconfirmed")

    def test_full_page_without_cursor_is_refined(self):
        pages = [{"data": [{"id":str(i)} for i in range(200)]}] + [{"data":[{"id":"201"}]}]*4
        with patch.object(m, "fetch", side_effect=pages):
            images, truncated = m.inventory([580300, 6137800, 580310, 6137810], "secret")
        self.assertFalse(truncated)
        self.assertEqual(len(images), 201)

    def test_ranking_prefers_two_clear_views_over_reverse_heading(self):
        def item(x, angle):
            return {"computed_geometry":{"coordinates":m.INVERSE.transform(x,6137800)},
                    "computed_compass_angle":angle}
        images = {"1":item(580300, 180), "2":item(580300, 0), "3":item(580304, 0)}
        segments = (np.array([4]), np.array([[580298,6137820]]),
                    np.array([[580306,6137820]]), np.array([[0,-1]]))
        result = m.select(images, {"x1_y-9"}, 2, segments, STRtree([]))
        self.assertCountEqual(result, [images["2"], images["3"]])
        blocked = STRtree([box(580295,6137810,580309,6137811)])
        self.assertFalse(m.visible_candidates(images["2"], (580300,6137800), segments, blocked))
