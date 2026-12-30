"""Exercise recovery without downloading municipal data or mutating a seed."""
from pathlib import Path
import tempfile
import unittest

from shapely import normalize
from shapely.geometry import box, mapping, Point

from regional_campaign import atomic, seal
import regional_campaign_geometry as geometry
from regional_campaign_chain import successor
import regional_props as props
from regional_world import GRID, digest, read
from world_grid import tile_bounds

GROUP = [[[-23, 2], [-23, 3]]]
FROZEN = "x-22_y2"
FRESH = "x-23_y2"


def batch(name, cells, **extra):
    params = dict(id=name, indices=cells, sources=[], **extra)
    return dict(id=name, indices=cells, params=params, fingerprint=geometry.fingerprint(params),
                sourcePlan=dict(sources=[], tiles=[dict(index=c) for c in cells]))


def audit(error):
    return dict(kind="cross-batch-validation", schemaVersion=1, edges=[], corners=[], passed=False,
                ownership=dict(passed=False, errors=[error]))


class GeometryRecovery(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.failed = self.root/"failure"
        self.label = "batch-005"
        self.folder = self.failed/"diagnostics"/self.label
        self.plan = seal(dict(request=dict(targetTotal=950), groups=[[]]*4+[GROUP]))
        self.world = dict(revision="w", tiles=[dict(id=FROZEN)])
        x, y, *_ = tile_bounds(-22, 2)
        self.poly = normalize(box(x, y+1, x+5, y+5))
        self.bid = "mvd-"+digest(self.poly.wkb)[:24]
        self.error = dict(type="cross-batch-prop-building", ids=["p", self.bid], ownerTiles=[FRESH, FROZEN])
        self.build = seal(dict(kind="regional-build-plan", schemaVersion=1, grid=GRID, requireFrozenSeed=True,
                               seedCombinedRevision="w", newTiles=2, targetTiles=3, targetAreaM2=3*256**2,
                               blockedSingletons=[], targetIndices=GROUP[0]+[[-22, 2]],
                               batches=[batch("old", [[-22, 2]], seedRevision="original"),
                                        batch("new", GROUP[0])]))
        atomic(self.failed/"plan.json", self.plan)
        atomic(self.folder/"build.json", self.build)
        atomic(self.folder/"cross-batch-audit.json", audit(self.error))
        atomic(self.folder/"result.json", dict(planRevision=self.build["revision"], passed=False,
                                               compositionError="Cross-batch seam/ownership conflict"))

    def replay(self):
        return geometry.replay(self.failed, self.root/"next", self.label, self.plan, [{}]*4, "cert",
                               self.world, {}, {}, None, {})

    def test_replay_and_rebuild_948_obstacle_against_verified_neighbor(self):
        revised, seen = self.replay()
        self.assertEqual(seen, {geometry.strategy(self.plan, 4, "w")})
        self.assertNotIn(geometry.strategy(revised, 4, "w"), seen)
        self.assertEqual(revised["groups"], self.plan["groups"])
        self.assertEqual(revised["repairs"][-1]["conflicts"], [self.error])
        self.assertEqual(read(self.root/"next/batch-005-retry-1/original.json"), self.plan)
        record = dict(id=self.bid, properties=dict(id=self.bid, owner=FROZEN), geometry=mapping(self.poly))
        atomic(self.root/"footprints.json", dict(features=[record]))
        entry = dict(path="footprints.json", sha256=digest((self.root/"footprints.json").read_bytes()))
        self.world["regions"] = [dict(tileIds=[FROZEN], footprints=entry)]
        rebuilt = geometry.inject(read(self.folder/"build.json"), self.root, self.world, revised["sharedContext"])
        self.assertEqual(rebuilt["batches"][0], self.build["batches"][0])
        self.assertNotEqual(rebuilt["revision"], self.build["revision"])
        fresh = rebuilt["batches"][1]
        self.assertNotEqual(fresh["fingerprint"], self.build["batches"][1]["fingerprint"])
        buildings = props.placement_buildings([], fresh["params"]["neighborBuildings"])
        x, y, *_ = self.poly.bounds
        point = Point(x-.05, y+2)
        item = dict(kind="lamp", evidence="municipal-inventory", positionXY=[point.x, point.y], sourcePosition=[point.x, point.y])
        self.assertEqual(props.position_candidate(item, box(0, 0, 1, 1), self.poly, buildings)[1],
                         "building-overlap")
        atomic(self.root/"footprints.json", dict(features=[]))
        with self.assertRaisesRegex(ValueError, "Corrupt neighbor"):
            geometry.inject(self.build, self.root, self.world, revised["sharedContext"])

    def test_outage_preserves_pending_strategy_and_rechecks_all_prior_proofs(self):
        revised, seen = self.replay()
        diagnostics = self.root/"next"
        atomic(diagnostics.parent/"plan.json", revised)
        atomic(diagnostics/"geometry.json", dict(certificate="cert", batch=self.label, retryCurrent=True))
        def retry():
            return geometry.replay(self.root, self.root/"continued", self.label, self.plan, [{}]*4,
                                   "cert", self.world, {}, {}, None, {})
        diagnostics.rename(self.root/"diagnostics")
        self.assertEqual(retry(), (revised, seen))
        atomic(self.root/"diagnostics/batch-005-retry-1/replacement.json", dict(revised, groups=[]))
        with self.assertRaisesRegex(ValueError, "replacement drift"):
            retry()

    def test_adjacent_new_packages_share_one_rectangle(self):
        second = [[-22, 2], [-22, 3]]
        original = GROUP+[second]
        result = geometry.context(original, audit(self.error))
        self.assertEqual(result["group"], [GROUP[0]+second])
        self.assertFalse(result["obstacles"])
        self.assertEqual(len(original), 2)
        impossible = GROUP+[[[-19, 2], [-19, 3]]]
        self.assertIsNone(geometry.shared_group(impossible, [(FRESH, "x-19_y2")]))

    def test_frozen_receiver_pins_observed_reference_and_frozen_props_are_not_moved(self):
        conflict = dict(type="cross-batch-reference-disagreement", tile=FROZEN,
                        missing=[["new", FRESH]], unexpected=[["old", FRESH]])
        self.assertEqual(geometry.context(GROUP, audit(conflict))["pins"], {"old": [FROZEN, FRESH]})
        self.assertIsNone(geometry.context(GROUP, audit(dict(self.error, ownerTiles=[FROZEN, FRESH]))))

    def test_no_geometry_retry_for_source_outage_or_wrong_checkpoint(self):
        atomic(self.folder/"result.json", dict(read(self.folder/"result.json"), sourceErrors={"a": "timeout"}))
        with self.assertRaisesRegex(ValueError, "Source failures"):
            self.replay()
        atomic(self.folder.parent/"geometry.json", dict(certificate="other", batch=self.label))
        with self.assertRaisesRegex(ValueError, "Wrong geometry checkpoint"):
            self.replay()

    def test_replay_refuses_changed_plan_and_foreign_world(self):
        self.world["revision"] = "other"
        with self.assertRaisesRegex(ValueError, "Failure does not match"):
            self.replay()
        atomic(self.failed/"plan.json", dict(self.plan, groups=[]))
        with self.assertRaisesRegex(ValueError, "history diverges"):
            self.replay()

    def test_chain_tracks_diagnostics_separately_and_clears_after_success(self):
        state = dict(operation="campaign", campaign_source="resume", certificate="c"*64,
                     checkpoint_run="123", urban_target="950", chain_retry="0")
        jobs = dict(campaign=dict(result="failure", outputs=dict(geometry="true")),
                    quality=dict(result="skipped"), archive=dict(result="skipped"))
        retry = successor(state, jobs, "124")
        self.assertEqual(retry, dict(state, area="geometry-124", chain_retry="1"))
        jobs["campaign"]["outputs"].update(certificate="a"*64, complete="false")
        second = successor(retry, jobs, "125")
        self.assertEqual(second["checkpoint_run"], "125")
        self.assertEqual(second["area"], "geometry-125")
        jobs["campaign"] = dict(result="success", outputs=dict(certificate="b"*64, complete="false"))
        self.assertFalse(successor(second, jobs, "126")["area"])
