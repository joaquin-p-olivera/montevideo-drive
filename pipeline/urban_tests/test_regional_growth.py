import unittest

import regional_distributed as distributed
import regional_growth as growth
import world_grid as grid


CAT = {"sheetCount": 1, "sheets": [{"id": "test", "url": "https://example.com/a",
                                     "bounds": [570000, 6130000, 585000, 6150000]}]}
WORLD = {"revision": "a"*64, "tiles": [{"id": grid.tile_id(x, 0), "index": [x, 0]} for x in (0, 1)],
         "regions": [{"id": "original", "revision": "b"*64, "tileIds": ["x0_y0", "x1_y0"]}]}


def survey(cells):
    tiles = [{"id": grid.tile_id(*c), "index": list(c), "bounds": grid.tile_bounds(*c),
              "sourceSheets": ["test"], "sourceStatus": "sources-planned",
              "evidence": {key: {"areaM2": 5, "lengthM": 8, "features": 2}
                           for key in growth.regional_survey.LAYERS}} for c in cells]
    return {"grid": grid.GRID, "kind": "regional-urban-survey", "candidateTiles": len(tiles), "tiles": tiles}


class Growth(unittest.TestCase):
    def test_exact_frozen_and_scheduled(self):
        data = survey([(x, y) for x in range(-3, 4) for y in range(4)])
        result = growth.generate(WORLD, [data], CAT, 11, 4, "test")
        plan = result["plan"]
        self.assertEqual((plan["targetTiles"], plan["newTiles"], plan["blockedSingletons"]), (13, 11, []))
        self.assertEqual(plan["seedCombinedRevision"], WORLD["revision"])
        self.assertEqual(plan["batches"][0]["params"]["seedRevision"], "b"*64)
        self.assertEqual(sum(s["tiles"] for s in result["schedule"]["shards"]), 11)
        distributed.validate_schedule(plan, result["schedule"])
        data["tiles"].reverse()
        self.assertEqual(result["plan"], growth.generate(WORLD, [data], CAT, 11, 4, "test")["plan"])

    def test_unsupported_stale_and_conflicting(self):
        a = survey([(0, 1), (1, 1), (2, 1)])
        b = survey([(0, 1)])
        a["tiles"][0]["evidence"]["streets"]["lengthM"] = 0
        a["tiles"][1]["sourceStatus"] = "no-index-overlap"
        self.assertEqual(set(growth.candidates([a], CAT, set())), {(2, 1)})
        with self.assertRaisesRegex(ValueError, "Conflicting"):
            growth.candidates([a, b], CAT, set())
        b["tiles"][0]["sourceSheets"] = ["old"]
        with self.assertRaisesRegex(ValueError, "Stale"):
            growth.candidates([b], CAT, set())

    def test_no_islands_or_singletons(self):
        for cells in ([(1, 1), (2, 2)], [(5, 1), (5, 2)], [(1, 1)]):
            with self.assertRaises(ValueError):
                growth.generate(WORLD, [survey(cells)], CAT, len(cells), 1, "test")

    def test_backtracks_to_avoid_unbuildable_tail(self):
        data = survey([(i, 1) for i in range(5)])
        plan = growth.generate(WORLD, [data], CAT, 5, 2, "test")["plan"]
        self.assertEqual(sorted(len(b["indices"]) for b in plan["batches"][1:]), [2, 3])
