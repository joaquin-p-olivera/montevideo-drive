import unittest
from unittest.mock import patch

from regional_campaign import seal
from regional_campaign_plan import batches, members
import regional_campaign_repair as repair
from regional_campaign_scale import URBAN_FIRST, frontier, progress, urban_areas, urban_selection


def row(x, y):
    return dict(id=f"x{x}_y{y}", index=[x, y], sourceSheets=["one"])


class UrbanPriority(unittest.TestCase):
    def test_expand_one_complete_ring_only_if_more_urban_cells_are_reachable(self):
        tiles = [dict(id=str(i), status="survey", edgeSteps=i//3+1, zonesM2=dict(urban=int(i >= 6)))
                 for i in range(12)]
        tiles.append(dict(id="island", status="survey", edgeSteps=None, zonesM2=dict(urban=1)))
        plan = dict(tiles=tiles)
        self.assertEqual(frontier(plan, 2), list("012345"))
        self.assertEqual(frontier(plan, 2, urban_first=True), list("012345678"))
        for t in tiles[:6]:
            t["zonesM2"]["urban"] = 1
        self.assertEqual(frontier(plan, 2, urban_first=True), list("012345"))

    def test_two_urban_blocks_beat_larger_nonurban_block_with_higher_demand(self):
        cells = [(-1, 0), (-2, 0), (0, 1), (0, 2), (1, 0), (2, 0), (3, 0), (4, 0)]
        rows = {c: row(*c) for c in cells}
        urban = {c: 500 if c[0] <= 0 else 0 for c in cells}
        demand = {c: 100000 for c in cells if c[0] > 0}
        for order in (rows, dict(reversed(list(rows.items())))):
            chosen = batches(order, {(0, 0)}, 4, 4, preferred=demand, urban=urban)
            self.assertEqual(set(members(chosen[0])), {rows[c]["id"] for c in cells[:4]})
        old = batches(rows, {(0, 0)}, 4, 4, preferred=demand)
        self.assertEqual(set(members(old[0])), {rows[c]["id"] for c in cells[4:]})

    def test_positive_intersection_counts_once_and_area_breaks_ties(self):
        rows = {(x, 0): row(x, 0) for x in [-2, -1, 1, 2]}
        plan = dict(tiles=[dict(r, zonesM2=dict(urban=100 if x < 0 else .01, suburban=10))
                           for (x, y), r in rows.items()])
        self.assertIsNone(urban_areas({}, plan))
        with self.assertRaises(ValueError):
            urban_areas(dict(selectionPolicy="unknown"), plan)
        urban = urban_areas(dict(selectionPolicy=URBAN_FIRST), plan)
        groups = batches(rows, {(0, 0)}, 2, 2, preferred={(2, 0): 999}, urban=urban)
        self.assertEqual(members(groups[0]), ["x-1_y0", "x-2_y0"])
        summary = urban_selection(urban, [rows[(1, 0)], rows[(2, 0)]], set())["urbanSelection"]
        self.assertEqual((summary["urbanSectors"], summary["urbanAreaM2"]), (2, .02))

    def test_nonurban_bridge_only_when_needed_and_listed_in_progress(self):
        rows = {(x, 0): row(x, 0) for x in range(1, 6)}
        areas = {(x, 0): 0 if x == 1 else 10 for x in range(6)}
        groups = batches(rows, {(0, 0)}, 4, 2, urban=areas)
        selected = [rows[tuple(c)] for g in groups for b in g for c in b]
        plan = dict(selected=selected, request=dict(targetTotal=5, count=4, photoLimit=0,
                    selectionPolicy=URBAN_FIRST, frontier=[r["id"] for r in rows.values()]),
                    **urban_selection(areas, selected, {(0, 0)}))
        self.assertEqual(plan["urbanSelection"]["otherSectors"], ["x1_y0"])
        history = []
        for i, group in enumerate(groups):
            history.append(dict(added=members(group),
                walls=dict(camera=dict(allocated=0, selected=0, analyzed=0, newSegments=0)),
                verification=dict(priorTiles=1+2*i, totalTiles=3+2*i, addedBuildings=0, addedProps=0,
                                  browserRoute=dict(residentAndReservedBytes=dict(maximum=0)))))
            stats = progress(plan, dict(history=history, complete=i == 1))
            self.assertEqual(stats["urban"], dict(reached=2+2*i, total=5, added=1+2*i, otherAdded=["x1_y0"]))

    def test_repair_counts_prefix_once_and_keeps_urban_priority(self):
        cells = [(i, 0) for i in range(-3, 4)]
        rows = {c: row(*c) for c in cells}
        prefix = [[[-1, 0], [0, 0]]]
        frozen = {(-1, 0), (0, 0)}
        plan = seal(dict(request=dict(targetTotal=4, count=4, batchSize=2, selectionPolicy=URBAN_FIRST),
                         groups=[prefix, [[[1, 0], [2, 0]]]],
                         selected=[rows[(i, 0)] for i in range(-1, 3)],
                         priorityScores={r["id"]: 1000 if c[0] > 0 else 1 for c, r in rows.items()}))
        territory = dict(revision="territory", tiles=[dict(r, zonesM2=dict(urban=int(c[0] <= 0)))
                                                     for c, r in rows.items()])
        available = {c: r for c, r in rows.items() if c not in frozen}
        with patch.object(repair.planner, "prospects", return_value=(territory, [], frozen, available)), \
                patch.object(repair.planner.expansion, "check_catalog"):
            result = repair.replace(plan, [{}], "cert", {}, {}, {}, {}, None, {"x2_y0"}, "audit", "build")
        self.assertEqual(result["groups"][0], prefix)
        self.assertEqual(result["urbanSelection"], dict(baseline=0, total=4, urbanSectors=4,
                                                        otherSectors=[], urbanAreaM2=4))
