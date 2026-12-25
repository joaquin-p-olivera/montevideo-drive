"""Recovery budget, independent evidence and metadata-only catalog integration."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import numpy as np

import regional_completion_sources as catalogs
import regional_playable_recovery as recovery
from regional_campaign import atomic, seal
from regional_mapillary import summarize
from regional_playable_sources import publish, screen
from regional_revisit_views import choose_pairs
from regional_world import digest, encoded


def sample(i):
    return dict(id=str(i), rotation=True, captured_at=1690000000000, samples=40, xy=(3.*i, 0.),
                chroma=np.ones(3), rel=1., brick=.01)


class RecoveryTests(TestCase):
    def setUp(self):
        self.sector = "x0_y0"
        self.wall = dict(summarize([sample(1), sample(2)]), wallId="w", frontage="likely-street")
        self.history = dict(revision="survey", used=["1", "2"], walls={self.sector: [self.wall]})

    def test_allocation_is_order_independent_and_bounded_for_every_mean(self):
        queue = {self.sector: [], "busy": list("abcdefghijk"), "empty": [], "light": ["z"]}
        for limit in range(2, 17):
            plan = recovery.allocate(queue, self.history, limit)
            self.assertEqual(plan, recovery.allocate(dict(reversed(queue.items())), self.history, limit))
            caps = [v["limit"] for v in plan.values()]
            self.assertEqual(sum(caps), limit*len(queue))
            self.assertTrue(2 <= min(caps) <= max(caps) <= min(16, 2*limit))
            self.assertGreaterEqual(plan[self.sector]["limit"], min(limit, 3))
        plan = recovery.allocate(queue, self.history, 4)
        self.assertGreater(plan["busy"]["limit"], 4)
        self.assertLess(plan["empty"]["limit"], 4)
        report = dict(job=dict(allocation=digest(encoded(plan)), limit=4), history=self.history,
                      sectors=queue, allocation=plan)
        recovery.validate_schedule(report)
        plan["empty"]["limit"] += 1
        with self.assertRaises(ValueError):
            recovery.validate_schedule(report)
        report["job"]["allocation"] = digest(encoded(plan))
        with self.assertRaises(ValueError):
            recovery.validate_schedule(report)

    def test_only_unmeasured_deferred_pairs_receive_priority(self):
        job = dict(policy={})
        part = dict(sector=self.sector, job=job, stats=dict(reasons={"a": "notSelected", "b": "noPair",
                                                                  "w": "notSelected"}))
        prior = dict(revision="survey", job=job, sectors={self.sector: "pin"}, parts={self.sector: part})
        wanted = {self.sector: {"a": "building", "b": "building"}}
        args = wanted, self.history, 4
        plan = recovery.schedule(None, prior, *args)
        self.assertEqual(plan[self.sector]["deferred"], ["a"])
        with self.assertRaises(ValueError):
            recovery.schedule(None, dict(prior, revision="other"), *args)
        positions = {str(i): (3*i, 0.) for i in range(4)}
        pairs = {("0", "1"): {"a"}, ("2", "3"): {"b"}}
        self.assertEqual(choose_pairs(positions, pairs, 2)[0], ["2", "3"])
        self.assertEqual(choose_pairs(positions, pairs, 2, deferred={"a"})[0], ["0", "1"])

    def compare(self, *, cast=True, missing=False):
        follow = recovery.Recovery(self.history, self.sector, dict(deferred=[]))
        follow.checks = {0: self.wall}
        follow.labels = {0: "w"}
        follow.search = {}
        raw = [sample(i) for i in (3, 4, 5)]
        if cast:
            raw[0]["chroma"][0] += .09
        follow.normalized[0] = [sample(i) for i in (3, 4, 6 if missing else 5)]
        ids = ["3", "4", "5", "6"]
        follow.counts.update(balanced=len(ids))
        observations = {0: raw}
        follow.assess(observations, ids, ids)
        self.assertEqual(observations, {})
        stats = dict(tile=self.sector, analyzedIds=ids, analyzed=len(ids), **follow.report({}, []))
        recovery.validate(stats, {}, self.history, dict(deferred=[]))
        return stats

    def test_normalization_uses_identical_triples_and_keeps_baseline_successes(self):
        for cast in (True, False):
            stats = self.compare(cast=cast)
            pair = stats["comparisons"]["w"]
            self.assertEqual(pair["before"], "chromaRange" if cast else "confirmed")
            self.assertEqual(pair["after"], "confirmed")
            self.assertEqual(stats["checks"]["w"], pair["normalized"] if cast else pair["original"])
        self.assertEqual(self.wall["confidence"], "limited")
        missing = self.compare(missing=True)
        self.assertFalse(missing["checks"])
        self.assertEqual(missing["comparisons"]["w"]["after"], "insufficientSamples")

    def test_replay_rejects_forged_comparisons(self):
        stats = self.compare()
        for key, value in (("id", "6"), ("captured_at", 1690000001000), ("xy", [99, 0]), ("chroma", [1, 2, 1])):
            bad = deepcopy(stats)
            bad["comparisons"]["w"]["normalized"][0][key] = value
            with self.assertRaises(ValueError):
                recovery.validate(bad, {}, self.history, dict(deferred=[]))
        with self.assertRaises(ValueError):
            recovery.validate(stats, {}, self.history, dict(deferred=["unknown"]))

    def test_catalog_uses_sealed_zones_and_retries_unavailable_probes(self):
        job, totals = dict(integration="source"), dict(complementarySectors=1)
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            out = root/"out"
            atomic(root/"survey.json", seal(dict(kind="street-survey", job=job, totals=totals,
                                                sectors={self.sector: "pin"}, failures={})))
            atomic(root/"complementary.json", seal(dict(job=job, totals=totals, zones=[dict(sector=self.sector)])))
            result = dict(catalogs.sources.summary({1: ("CC BY 4.0", 0)}, False, 0, True), checkedUTC="t")
            with patch.object(catalogs, "probe", side_effect=lambda p,*_: result if p == "commons" else
                       dict(status="unavailable", checkedUTC="t")) as probe:
                catalogs.street_queue(root, out, "source")
                self.assertEqual(probe.call_count, 2)
            with patch.object(catalogs, "probe", return_value=result) as probe:
                catalogs.street_queue(root, out, "source")
                self.assertEqual(probe.call_count, 1)
                self.assertEqual(probe.call_args.args[0], "panoramax")
                with self.assertRaises(ValueError):
                    catalogs.street_queue(root, out, "wrong")
            counts = catalogs.verified(out/"summary.json")["providers"]
            self.assertEqual(counts["commons"]["labeledWithHeading"], 1)

    def test_source_map_does_not_mix_different_references_or_clear_rights(self):
        a = catalogs.sources.summary({1: ("CC BY 4.0", None), 2: ("unknown", 0)}, False, 0, True)
        b = catalogs.sources.summary({}, True, 0, True)
        row = dict(commons=a, panoramax=b)
        self.assertEqual(screen(row)["action"], "referenceOnly")
        self.assertFalse(screen(row)["complete"])
        self.assertEqual(screen(dict(commons=b, panoramax=b))["action"], "incomplete")
        row["panoramax"] = catalogs.sources.summary({"abc": ("CC BY-SA 4.0", 0)}, False, 0, True)
        gaps = seal(dict(zones=[dict(sector=self.sector, walls=dict(noPair=["a","b"]))]))
        catalog = seal(dict(kind="catalog-review", reviewOnly=True, gaps=gaps["revision"], sectors={self.sector:row}))
        with TemporaryDirectory() as tmp:
            report = publish(gaps, catalog, Path(tmp))
            self.assertTrue(report["reviewOnly"])
            self.assertEqual(report["totals"], {"verifyPoseAndRights": 1})
            self.assertEqual(report["sectors"][self.sector]["walls"], 2)
            self.assertEqual([c["provider"] for c in report["sectors"][self.sector]["candidates"]], ["panoramax"])
            with self.assertRaises(ValueError):
                publish(gaps, dict(catalog, gaps="foreign"), Path(tmp))

    def test_retry_keeps_deferred_walls_outside_the_active_search(self):
        entry = dict(sector=self.sector, job=dict(policy={}),
                     stats=dict(reasons={"a": "noVisibleView", "b": "noSamples"}, search=dict(partialScope=True)))
        prior = dict(revision="survey", job=entry["job"], sectors={self.sector: "pin"},
                     allocation={self.sector: dict(deferred=["a", "b"])}, parts={self.sector: entry})
        targets = {self.sector: dict(a="b", b="b")}
        result = recovery.schedule(None, prior, targets, self.history, 4)
        self.assertEqual(result[self.sector]["deferred"], ["a"])
        entry["stats"]["search"]["partialScope"] = False
        self.assertFalse(recovery.schedule(None, prior, targets, self.history, 4)[self.sector]["deferred"])

    def test_true_north_sector_screen_and_unavailable_metadata(self):
        from regional_playable_sources import INVERSE, direction, tile_bounds, verify_commons

        west, south, east, north = tile_bounds(0, 0)
        lon, lat = INVERSE.transform(west-20, (south+north)/2)
        tags = dict(GPSLongitude=lon, GPSLatitude=lat, GPSImgDirection="180/2",
                    GPSImgDirectionRef="T", FocalLengthIn35mmFilm=28)
        image = dict(mime="image/jpeg", extmetadata=dict(LicenseShortName={"value": "CC BY 4.0"}))

        def check(**changes):
            image["metadata"] = [dict(name=k, value=v) for k, v in dict(tags, **changes).items()]
            return direction(image, "CC-BY-4.0", self.sector)

        self.assertEqual(check(), "checkCalibration")
        self.assertEqual(check(GPSImgDirection=270), "outsideCenterRay")
        self.assertEqual(check(GPSImgDirectionRef="M"), "unknownHeading")
        self.assertEqual(check(GPSImgDirection="1/0"), "unknownHeading")
        self.assertEqual(check(GPSLatitude=0), "positionMismatch")
        self.assertEqual(check(FocalLengthIn35mmFilm=0), "unknownFocalLength")
        self.assertEqual(direction(image, "CC0-1.0", self.sector), "reviewLicenseOrFormat")
        item = dict(provider="commons", id="42", licenseLabel="CC-BY-4.0")
        with patch.object(catalogs.sources, "fetch", side_effect=TimeoutError()) as fetch:
            verify_commons({self.sector: dict(candidates=[item]), "x1_y0": dict(candidates=[dict(item)])})
            self.assertEqual(fetch.call_args.kwargs["pageids"], "42")
            self.assertEqual(item["geometry"], "unavailable")
