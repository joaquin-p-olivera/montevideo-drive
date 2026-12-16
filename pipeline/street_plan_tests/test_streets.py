import unittest

from shapely import box, LineString, STRtree

import regional_street_plan as streets


class Streets(unittest.TestCase):
    def layers(self, walks=()):
        return {k:STRtree(walks if k=="sidewalks" else []) for k in streets.LAYERS}

    def test_shared_edge_before_clipping(self):
        tree = self.layers([box(-5,5,35,8)])
        road, walk, curb = streets.surfaces(tree,[LineString([(-10,0),(40,0)])],box(0,-10,25,10))
        self.assertEqual(walk.area,75)
        self.assertEqual(walk.intersection(road).area,0)
        # The road buffer wraps narrow isolated walks, but clipping cannot add curbs.
        self.assertTrue(all(y in (5,8) for p in streets.parts(curb,"LineString") for x,y in p.coords))

    def test_no_synthetic_walk_or_curb(self):
        road, walk, curb = streets.surfaces(self.layers(),[],box(0,0,10,10))
        self.assertTrue(road.is_empty and walk.is_empty and curb.is_empty)

    def test_boundary_line_belongs_to_east(self):
        line = LineString([(580000,6140000),(580000,6140100)])
        self.assertEqual(list(streets.owned_lines(line,(-1,0))),[])
        self.assertEqual(list(streets.owned_lines(line,(0,0))),[line])

    def test_axis_order_and_unknown_survive_clip(self):
        line = LineString([(580300,6140100),(579970,6140100)])
        row = {"id":"im:1","direction":"unknown","reason":"gap"}
        tile = streets.build_tile((0,0),self.layers(),STRtree([line]),[row],[])
        self.assertEqual(tile["axes"][0]["direction"],"unknown")
        self.assertEqual(tile["axes"][0]["pts"],[(580256.,6140100.),(580000.,6140100.)])

    def test_pedestrian_axis_does_not_generate_road(self):
        line = LineString([(580300,6140100),(579970,6140100)])
        tile = streets.build_tile((0,0),self.layers(),STRtree([line]),[{"reason":"outside-road-scope"}],[])
        self.assertEqual(tile["axes"],[])
        self.assertEqual(tile["metrics"]["roadM2"],0)

    def test_reviewed_nodes_have_one_owner_each(self):
        root = streets.Path(__file__).resolve().parents[1]/"reference/growth-300"
        cells = {tuple(c) for c in streets.read(root/"target.json")["targets"]["growth-300"]["indices"]}
        doc = streets.read(root/"nodes.json")
        self.assertEqual(len(cells),300)
        rows = streets.sign_index(doc, cells)
        self.assertEqual(sum(map(len, rows.values())),1071)
        with self.assertRaises(ValueError):
            streets.sign_index(doc, set())
