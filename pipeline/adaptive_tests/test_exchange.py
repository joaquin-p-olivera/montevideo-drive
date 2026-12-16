"""Cross-group exchanges on synthetic inventories. No network or photo downloads."""
from collections import Counter
from copy import deepcopy
from itertools import combinations
from math import comb
import random
import unittest
from unittest.mock import patch

import regional_adaptive_diagnostics as diagnostics
import regional_adaptive_exchange as exchange
import regional_revisit_views as views
from test_recovery import DAY, STAMP


def select(images, limit, n, priority, excluded=()):
    checks = {i:dict(wallId=str(i), sources=[dict(capturedDateUTC="2023-01-01")]) for i in range(n)}
    trace = diagnostics.Trace()
    with patch.object(views.survey, "location", side_effect=lambda x:(x["x"],0)), \
         patch.object(views.world_grid, "tile_id", return_value="s"), \
         patch.object(views.survey, "visible_candidates", side_effect=lambda x,*_:x["hits"]):
        keys, paired = views.select(images, set(excluded), {"s"}, None, None, limit, checks,
                                    trace=trace, priority=priority)
    return keys, dict(selected=len(keys), pairedTargets=paired, limitedTargets=n,
                      diagnostics=dict(priority=trace.priority, allocation=trace.allocation))


class Exchange(unittest.TestCase):
    def example(self, reverse=False):
        # Pair 6,7 is chosen first for missing wall 2. Replacing it with 0,1
        # keeps that wall and forms a second triple sharing camera 2.
        hits = {0:{0,2}, 1:{0,2}, 2:{0,1}, 3:{1}, 4:{1}, 6:{2}, 7:{2}}
        images = {str(i):dict(x=i*12, hits=hits[i], computed_compass_angle=0, captured_at=STAMP)
                  for i in sorted(hits, reverse=reverse)}
        return select(images, 5, 2, ["0","1"])

    def test_exchange_reopens_the_initial_pair_and_accounts_for_every_removal(self):
        keys, report = self.example()
        self.assertEqual((keys, report), self.example(reverse=True))
        self.assertEqual(keys, list("01234"))
        exchange.validate(report, 1, 2, 5)
        log = report["diagnostics"]["allocation"]
        self.assertEqual(log["preferred"]["decision"], "sameSelection")
        self.assertEqual(log["stop"], "covered")
        totals = {}
        exchange.summarize(totals, log)
        self.assertEqual(totals["beforeExchange"], dict(images=5,pairs=1,triples=1,priority=1))
        self.assertEqual(totals["afterExchange"], dict(images=5,pairs=1,triples=2,priority=2))
        self.assertEqual(totals["exchanges"], dict(accepted=1,tripleLoss=4,noPriorityGain=5))

    def test_tampered_decisions_and_incomplete_removal_sets_are_rejected(self):
        _, report = self.example()
        for field, value in (("decision","accepted"), ("count",1), ("images",6), ("priority",True)):
            bad = deepcopy(report)
            bad["diagnostics"]["allocation"]["rounds"][0]["outcomes"][0][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                exchange.validate(bad, 1, 2, 5)
        for field, value in (("stop","roundLimit"), ("rounds",[])):
            bad = deepcopy(report)
            bad["diagnostics"]["allocation"][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                exchange.validate(bad, 1, 2, 5)

    def test_hard_limit_and_three_camera_removals(self):
        trace = diagnostics.Trace()
        for i in range(51):
            trace.visible(str(i), dict(captured_at=STAMP), (i*3,0), {1} if i>=48 else set())
        outcomes = list(exchange.alternatives(set(map(str,range(48))), ["48","49","50"],
                                              {}, trace, {1:""}, {1}))
        self.assertEqual(len(outcomes), 1)
        values, count, keys = outcomes[0]
        self.assertEqual((values,count,len(keys)), ((48,0,1,1),comb(48,3),48))

    def test_sparse_and_dense_inventories_against_independent_enumeration(self):
        rng = random.Random(166)
        gains = Counter()
        for limit in (3,4,5,6,8,12,16,24,48):
            for _ in range(50):
                images = {str(i):dict(x=i*1.6, computed_compass_angle=0,
                                      captured_at=STAMP+DAY*rng.randrange(135),
                                      hits={k for k in range(10) if rng.random()<.35})
                          for i in range(rng.randint(8,25))}
                keys, report = select(images, limit, 6, ["0","1","2"], {"0"})
                self.assertNotIn("0", keys)
                self.assertLessEqual(len(keys), limit)
                exchange.validate(report, 4, 3, limit)
                totals = {}
                exchange.summarize(totals, report["diagnostics"]["allocation"])
                before, after = totals["beforeExchange"], totals["afterExchange"]

                def feasible(wall, size):
                    visible = [images[k] for k in keys if wall in images[k]["hits"]]
                    for group in combinations(visible, size):
                        times = [v["captured_at"] for v in group]
                        if size == 3 and max(times)-min(times) > 90*DAY:
                            continue
                        if all(abs(a["x"]-b["x"]) >= 2 for a,b in combinations(group,2)):
                            return True
                    return False

                triples = {k for k in range(6) if feasible(k,3)}
                pairs = sum(feasible(k,2) for k in range(6,10))
                self.assertEqual(after, dict(images=len(keys), pairs=pairs, triples=len(triples),
                                             priority=len(triples & {0,1,2})))
                self.assertEqual(before["images"], after["images"])
                for k in ("pairs","triples","priority"):
                    self.assertGreaterEqual(after[k],before[k])
                gains["improved"] += after["priority"] > before["priority"]
                gains["before"] += before["priority"]
                gains["after"] += after["priority"]
        # Floors from the fixed seed make regressions visible without pinning tie-breaks.
        self.assertGreaterEqual(gains["improved"], 55)
        self.assertGreaterEqual(gains["after"]-gains["before"], 59)

    def test_stop_when_fresh_views_disappear(self):
        images = {str(i):dict(x=i*3, hits={0}, computed_compass_angle=0, captured_at=STAMP)
                  for i in range(3)}
        keys, report = select(images, 3, 1, ["0"], {"2"})
        self.assertEqual(keys, [])
        exchange.validate(report, 0, 1, 3)
        self.assertEqual(report["diagnostics"]["allocation"]["stop"], "unavailable")

    def test_dense_inventory_caps_proposals_and_rounds(self):
        # Start with four disjoint non-priority triples. Each accepted
        # exchange can replace one of those with one priority triple.
        trace = diagnostics.Trace()
        for i in range(60):
            trace.visible(str(i), dict(captured_at=STAMP), (3*i,0), {i//3 if i < 12 else 4+(i-12)//12})
        base = (list(map(str,range(12))),0)
        keys, pairs = exchange.optimize(base, lambda _:base, {}, trace, dict.fromkeys(range(8),""),
                                        {4,5,6,7})
        log = trace.allocation
        self.assertEqual(log["stop"], "roundLimit")
        self.assertEqual(len(log["rounds"]), 3)
        for step in log["rounds"]:
            self.assertEqual(step["additions"], {"3":16})
        self.assertEqual(trace.priority["selected"], 3)
        exchange.validate(dict(selected=len(keys), pairedTargets=pairs, limitedTargets=8,
                               diagnostics=dict(priority=trace.priority,allocation=log)), 0, 4, 12)
