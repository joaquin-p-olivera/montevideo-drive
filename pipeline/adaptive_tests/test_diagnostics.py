"""Exercise the selection funnel without network access or image files."""
from collections import Counter
from datetime import timedelta
import unittest
from unittest.mock import patch

import numpy as np

import regional_adaptive_diagnostics as diagnostics
import regional_adaptive_recovery as recovery
import regional_revisit_views as views
from test_recovery import DAY, STAMP, limited, sample


class Choice(unittest.TestCase):
    def test_dense_sampling_keeps_one_coherent_burst(self):
        # The historical 16 evenly spaced entries all miss a valid three-shot run.
        positions = {str(k): (k*3., 0.) for k in range(61)}
        day = recovery.capture_day(STAMP)
        dates = {k: day-timedelta(days=int(k)*100) for k in positions}
        for k in ("1","2","3"):
            dates[k] = day-timedelta(days=200)
        spread = [str(k) for k in range(0,61,4)]
        self.assertFalse(list(recovery.triples(spread, positions, dates, "")))
        groups = list(recovery.triples(positions, positions, dates, "", inventory=True))
        self.assertEqual(groups, [("3","2","1")])
        self.assertEqual(groups, list(recovery.triples(reversed(positions), positions, dates, "", inventory=True)))

    def test_weaker_sample_does_not_displace_stronger_same_day_evidence(self):
        wall = limited()
        solid = [sample(i) for i in (3,4,5)]
        outlier = dict(sample(6), samples=10, chroma=np.array([1.1,.9,1.]))
        for rows in (solid+[outlier], [outlier]+solid[::-1]):
            reason, receipt = recovery.assess(wall,rows)
            self.assertEqual(reason, "confirmed")
            self.assertEqual({r["id"] for r in receipt}, {"3","4","5"})
        # No trying other combinations until a desired color passes.
        reason, receipt = recovery.assess(wall, solid+[dict(outlier,samples=50)])
        self.assertEqual((reason,receipt), ("chromaRange",None))
        newer = dict(outlier, captured_at=STAMP+DAY)
        self.assertEqual(recovery.assess(wall,solid+[newer])[0], "chromaRange")

    def test_new_checks_reject_drift_hidden_by_clipping(self):
        # Mean luminance close to one, with the red channel saturating after exposure.
        rows = [dict(sample(k),chroma=np.array([1.2,.94,1.]),rel=1.3) for k in (3,4,5)]
        wall = dict(limited(), **recovery.survey.summarize(rows))
        wall.update(confidence="limited",sources=limited()["sources"])
        reason, result = recovery.assess(wall,rows)
        self.assertEqual((reason,result),("clippedRGB",None))
        original = [{k:v for k,v in r.items() if k != "date"} for r in rows]
        checks = {wall["wallId"]: original}
        recovery.validate([wall],checks,{"3","4","5"},archived=True)
        with self.assertRaises(ValueError):
            recovery.validate([wall],checks,{"3","4","5"})
        original[0]["rotation"] = False
        with self.assertRaises(ValueError):
            recovery.validate([wall],checks,{"3","4","5"},archived=True)

    def test_measured_failures_are_distinct(self):
        wall = limited()
        for change, expected in ((dict(rotation=False),"uncalibrated"), (dict(captured_at=0),"missingDate"),
                                 (dict(captured_at=STAMP-DAY),"olderThanSource"),
                                 (dict(captured_at=STAMP+91*DAY),"dateWindow"),
                                 (dict(xy=(12.,0.)),"cameraSpacing")):
            self.assertEqual(recovery.assess(wall,[sample(3),sample(4),dict(sample(5),**change)])[0],expected)
        for change, expected in ((dict(estimatedMaterial="brick"),"materialMismatch"),
                                 (dict(rgb=[.25]*3),"rgbDrift"), (dict(tintSRGB=[.35]*3),"tintDrift")):
            self.assertEqual(recovery.assess(dict(wall,**change),[sample(i) for i in (3,4,5)])[0],expected)
        self.assertEqual(recovery.assess(wall,[sample(3),sample(3),sample(4)])[0],"insufficientSamples")
        cool = [dict(sample(i),chroma=np.array([.8,1.,1.2])) for i in (3,4,5)]
        self.assertEqual(recovery.assess(wall,cool)[0], "untrustedColor")
        noisy = [dict(sample(i),chroma=np.array(c)) for i,c in enumerate(
            ([1.,1.,1.], [1.05,1.,1.], [1.,1.05,1.]),3)]
        self.assertEqual(recovery.assess(wall,noisy)[0], "colorSpread")


class Funnel(unittest.TestCase):
    def test_inventory_filters_and_projection_shortfall(self):
        trace = diagnostics.Trace()
        images = {str(k):dict(n=k,computed_compass_angle=0,captured_at=STAMP) for k in range(9)}
        del images["3"]["computed_compass_angle"]
        def location(item):
            return None if item["n"] == 1 else (item["n"]*3.,0.)
        with patch.object(views.survey,"location",side_effect=location), \
             patch.object(views.world_grid,"tile_at",side_effect=lambda x,y:(x,y)), \
             patch.object(views.world_grid,"tile_id",side_effect=lambda x,y:"other" if x==6 else "s"), \
             patch.object(views.survey,"visible_candidates",
                          side_effect=lambda item,*_:set() if item["n"]==4 else {7}):
            keys,_ = views.select(images,{"0"},{"s"},None,None,3,{7:limited()},trace=trace)
        self.assertEqual(trace.photos, Counter(history=1,invalidLocation=1,outsideContext=1,
                                               invalidHeading=1,noVisibleTarget=1))
        self.assertEqual(len(keys),3)
        self.assertEqual(len(trace.positions),4)
        for k,chosen,analyzed,reason in ((8,keys,keys,"tooFewVisible"),
                                        (7,keys[:2],keys[:2],"notSelected"),
                                        (7,keys,keys[:2],"downloadOrCamera"),
                                        (7,keys,keys,"insufficientSamples")):
            self.assertEqual(trace.shortfall(k,limited(),chosen,analyzed),reason)

    def test_missing_outcomes(self):
        for samples, reason in (([], "noSamples"), ([sample(1)], "singleView"),
                                ([sample(1),dict(sample(2),xy=(3.,0.))],"cameraSpacing"),
                                ([sample(1),sample(2)], "colorRejected")):
            self.assertEqual(diagnostics.missing_reason(samples,False), reason)
        self.assertEqual(diagnostics.missing_reason([sample(1),sample(2)],True), "measured")


class Allocation(unittest.TestCase):
    def select(self, *, priority=("A",), excluded=(), shared=False, stale=False, reverse=False):
        # One missing pair and room for just one more triple. B wins the
        # ordinary tie-break on image IDs. C can share B's entire triple.
        images = {str(i):dict(n=i, computed_compass_angle=0,
                              captured_at=STAMP-(DAY if i==2 and stale else 0))
                  for i in (reversed(range(8)) if reverse else range(8))}
        checks = {i:dict(limited(), wallId=wid) for i,wid in enumerate("ABC")}
        trace = diagnostics.Trace()

        def visible(item, *_):
            if item["n"] < 2:
                return {3}
            if item["n"] < 5:
                return {0}
            return {1,2} if shared else {1}

        with patch.object(views.survey, "location", side_effect=lambda x:(3*x["n"],0)), \
             patch.object(views.world_grid, "tile_id", return_value="s"), \
             patch.object(views.survey, "visible_candidates", side_effect=visible):
            keys, pairs = views.select(images, set(excluded), {"s"}, None, None, 5, checks,
                                       trace=trace, priority=priority)
        self.assertEqual(pairs, 1)
        return keys, trace.priority

    def test_recover_one_triple_without_losing_the_missing_pair(self):
        self.assertEqual(self.select(priority=())[0], list("01567"))
        expected = (list("01234"), dict(available=1, baseline=0, selected=1))
        self.assertEqual(self.select(), expected)
        self.assertEqual(self.select(reverse=True), expected)

    def test_history_and_date_can_erase_a_prior_opportunity(self):
        expected = (list("01567"), dict(available=0, baseline=0, selected=0))
        self.assertEqual(self.select(excluded=["2"]), expected)
        self.assertEqual(self.select(stale=True), expected)

    def test_no_trade_of_two_checks_for_one(self):
        self.assertEqual(self.select(shared=True), (list("01567"), dict(available=1, baseline=0, selected=0)))
        self.assertEqual(self.select(priority=("B",)), (list("01567"), dict(available=1, baseline=1, selected=1)))
