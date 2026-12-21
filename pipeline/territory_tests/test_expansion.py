"""Exercise the planner-to-builder handoff without downloading imagery or point clouds."""
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import regional_expansion as expansion
from regional_campaign import seal
from regional_world import GRID, encoded, read
import world_grid as grid


class Expansion(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.args = SimpleNamespace(count=4, job=0, out=root/"run", world=root, index=root/"index.json",
                                    revision="a"*64, observations=root/"measurements.json", catalog=None,
                                    survey=expansion.sources.ROOT/"edge-survey.json", roofer="roofer", plan_only=False)
        self.report = read(self.args.survey)
        self.targets = {t["id"] for t in self.report["tiles"]}
        tiles = [dict(id=grid.tile_id(x, 1), index=[x, 1]) for x in range(-27, -23)]
        self.world = dict(revision=self.args.revision, tiles=tiles,
                          regions=[dict(id="original", revision="b"*64, tileIds=[t["id"] for t in tiles])])
        self.plan = dict(revision="c"*64, tiles=[dict(id=k, status="candidate", edgeSteps=1)
                                                for k in sorted(self.targets)])
        self.data = expansion.sources.load(expansion.sources.SOURCE)
        sheets = [dict(id=s["id"], bounds=s["bounds"], url="https://example.org/lidar" if s["available"] else None)
                  for s in self.data["sheets"]]
        self.catalog = dict(sheetCount=len(sheets), sheets=sheets)
        observations = seal(dict(kind="regional-wall-observations", schemaVersion=1, crs=GRID["crs"],
                                 worldRevision=self.args.revision, tiles=[]))
        counts = dict(buildings=0, buildingsWithFronts=0, fronts=0, measuredTints=0, missingPhotos=0)
        self.index = seal(dict(kind="regional-front-index", schemaVersion=1, crs=GRID["crs"],
                               worldRevision=self.args.revision, observationRevision=observations["revision"],
                               tiles=[dict(counts, id=t["id"], surveyed=False) for t in tiles],
                               totals=counts, surveyJobs=[]))
        self.args.observations.write_bytes(encoded(observations))
        self.args.index.write_bytes(encoded(self.index))
        (root/"world.json").write_bytes(encoded(self.world))

    def test_exact_frozen_plan_and_no_construction_in_dry_run(self):
        self.args.plan_only = True
        with patch.object(expansion.archive, "verify_world"), patch.object(expansion.lidar, "fetch_catalog",
                return_value=self.catalog), patch.object(expansion.territory, "build", return_value=self.plan), \
                patch.object(expansion, "build") as build:
            expansion.run(self.args)
            build.assert_not_called()
        plan = read(self.args.out/"planning/plan.json")
        expansion.builder.validate_plan(plan)
        self.assertTrue(plan["requireFrozenSeed"])
        self.assertEqual((plan["seedCombinedRevision"], plan["newTiles"]), (self.args.revision, 4))
        self.assertFalse((self.args.out/"summary.json").exists())
        with self.assertRaises(FileExistsError):
            expansion.run(self.args)

    def test_never_borrow_outside_targets_or_ineligible_cells(self):
        for key, value in (("status", "prior-repair"), ("status", "check-lidar"), ("edgeSteps", None)):
            tile = self.plan["tiles"][0]
            original = tile[key]
            tile[key] = value
            with self.assertRaisesRegex(ValueError, "Only 3"):
                expansion.select(self.plan, self.report, self.targets, self.world, self.catalog, 4)
            tile[key] = original
        with self.assertRaisesRegex(ValueError, "Only 3"):
            expansion.select(self.plan, self.report, self.targets-{"x-27_y2"}, self.world, self.catalog, 4)

    def test_live_job_uses_rank_and_rejects_disconnected_windows(self):
        self.args.job = 1
        job = dict(indices=[-27, 2, -23, 3], targets=sorted(self.targets), edgeSteps=1)
        with patch.object(expansion.lidar, "fetch_catalog", return_value=self.catalog), \
                patch.object(expansion.territory, "build", side_effect=[dict(surveyJobs=[job], revision="x"),
                                                                       self.plan]), \
                patch.object(expansion.survey, "survey", return_value=self.report) as fetch:
            expansion.prepare(self.args, self.world, self.index, self.data, None)
            fetch.assert_called_once_with(self.catalog, job["indices"])
        self.args.out = self.args.out/"other"
        job["edgeSteps"] = 2
        with patch.object(expansion.lidar, "fetch_catalog", return_value=self.catalog), \
                patch.object(expansion.territory, "build", return_value=dict(surveyJobs=[job])), \
                patch.object(expansion.survey, "survey") as fetch, self.assertRaisesRegex(ValueError, "touch"):
            expansion.prepare(self.args, self.world, self.index, self.data, None)
        fetch.assert_not_called()

    def test_reject_shifted_lidar_and_mixed_artifacts(self):
        sid = self.report["tiles"][0]["sourceSheets"][0]
        next(s for s in self.catalog["sheets"] if s["id"] == sid)["bounds"] = [1, 2, 3, 4]
        with self.assertRaisesRegex(ValueError, "envelopes"):
            expansion.check_catalog(self.data, self.catalog, self.report["tiles"])
        observations = read(self.args.observations)
        with self.assertRaisesRegex(ValueError, "coverage"):
            expansion.validate_inputs(dict(self.world, tiles=[]), self.index, observations, self.args.revision)
        observations["tiles"].append(dict(tile="x0_y0"))
        with self.assertRaisesRegex(ValueError, "Incompatible"):
            expansion.validate_inputs(self.world, self.index, observations, self.args.revision)

    def test_failed_composition_stops_before_migration(self):
        failed = dict(passed=False, compositionError="inconsistent seam")
        with patch.object(expansion.archive, "verify_world"), patch.object(expansion.lidar, "fetch_catalog",
                return_value=self.catalog), patch.object(expansion.territory, "build", return_value=self.plan), \
                patch.object(expansion.builder, "seed"), patch.object(expansion.builder, "execute", return_value=failed), \
                patch.object(expansion, "enrich") as enrich, self.assertRaisesRegex(ValueError, "inconsistent seam"):
            expansion.run(self.args)
        enrich.assert_not_called()
        last = read(self.args.out/"progress.json")["steps"][-1]
        self.assertEqual((last["name"], last["status"]), ("reconstruction", "failed"))
        self.assertFalse((self.args.out/"summary.json").exists())

    def test_budget_before_io(self):
        for count in (1, 13):
            self.args.count = count
            with self.assertRaisesRegex(ValueError, "2–12"):
                expansion.run(self.args)
            self.assertFalse(self.args.out.exists())
