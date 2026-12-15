"""No GIS libraries or network required."""
import math
import unittest
from world_grid import ANCHOR, SIZE, HALO, plan, tile_at, tile_bounds, tile_id


class GridTests(unittest.TestCase):
    def test_half_open_boundaries_and_negative_indices(self):
        x, y = ANCHOR
        self.assertEqual(tile_at(x, y), (0, 0))
        self.assertEqual(tile_at(x - .001, y - .001), (-1, -1))
        self.assertEqual(tile_at(x + SIZE, y + SIZE), (1, 1))
        self.assertEqual(tile_at(x - SIZE, y - SIZE), (-1, -1))
        self.assertEqual(tile_bounds(-1, -1), [x-SIZE, y-SIZE, x, y])
        self.assertEqual(tile_id(-1, 2), "x-1_y2")

    def test_plan_exact_edge(self):
        x, y = ANCHOR
        result = plan([x, y, x + SIZE, y + SIZE])
        self.assertEqual(len(result["tiles"]), 1)
        t = result["tiles"][0]
        self.assertEqual(t["bounds"], t["intersectionBounds"])
        self.assertEqual(t["processingBounds"], [x-HALO, y-HALO, x+SIZE+HALO, y+SIZE+HALO])
        self.assertEqual(t["status"], "planned")

    def test_buceo_coverage(self):
        bbox = [579800, 6137450, 580900, 6138450]
        result = plan(bbox)
        tiles = result["tiles"]
        self.assertEqual(len(tiles), 20)
        self.assertEqual(len({t["id"] for t in tiles}), len(tiles))
        area = sum((x1-x0)*(y1-y0) for x0,y0,x1,y1 in
                   (t["intersectionBounds"] for t in tiles))
        self.assertEqual(area, 1_100_000)
        for t in tiles:
            x0, y0, x1, y1 = t["bounds"]
            self.assertEqual((x1-x0, y1-y0), (256,256))
            self.assertEqual(tile_at(x0,y0), tuple(t["index"]))

    def test_invalid_bounds(self):
        for bbox in ([0,0,0,1], [1,1,0,0], [0,0,1,math.inf], [1,2,3],
                     [0,0,1_000_000,1_000_000]):
            with self.subTest(bbox=bbox), self.assertRaises(ValueError):
                plan(bbox)


if __name__ == "__main__":
    unittest.main()
