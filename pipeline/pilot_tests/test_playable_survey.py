"""Street survey evidence, cross-sector reservations, replay and promotion."""
from base64 import b64decode
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from regional_campaign import atomic, seal
from regional_playable import binary
from regional_playable_streets import paint
from regional_playable_survey import apply_sector, archive, completed_survey, groups, load, promote, run, validate
from regional_world import digest, encoded


class Survey(TestCase):
    def setUp(self):
        self.key = "x0_y0"
        endpoints = [[0., 0.], [4., 0.]]
        self.wall = digest(encoded(["house", endpoints]))[:24]
        self.owners = {self.wall: "house"}
        self.rows = [dict(wall=self.wall, building="house", source="procedural")]
        self.obs = dict(wallId=self.wall, buildingId="house", endpoints=endpoints, frontage="likely-street",
                        photos=2, sources=[dict(imageId="1"), dict(imageId="2")], spread=.02,
                        estimatedMaterial="brick", tintSRGB=[.5, .25, .1], confidence="limited")
        self.stats = dict(tile=self.key, selected=2, selectedIds=["1", "2"], analyzed=2,
                          analyzedIds=["1", "2"], newSegments=1)
        self.job = dict(integration="source", limit=2, plan="plan")
        self.part = dict(job=self.job, sector=self.key, targets=1, stats=self.stats, walls=[self.obs])

    def test_disjoint_camera_windows(self):
        tiles = {i: dict(bounds=[256*i, 0, 256*i+256, 256]) for i in range(6)}
        self.assertEqual(list(groups(list(tiles), tiles)), [[0, 2, 4], [1, 3, 5]])

    def test_camera_ledger_and_target_identity(self):
        used = set()
        validate(self.part, self.job, self.owners, used)
        self.assertEqual(used, {"1", "2"})
        with self.assertRaises(ValueError):
            validate(self.part, self.job, self.owners, used)
        for change in (dict(job=dict(self.job, limit=4)), dict(stats=dict(self.stats, analyzedIds=["1", "3"])),
                       dict(walls=[dict(self.obs, buildingId="other")]), dict(walls=[dict(self.obs, photos=1)])):
            with self.assertRaises(ValueError):
                validate(dict(self.part, **change), self.job, self.owners, set())

    def test_only_confirmed_street_measurements_change_masonry(self):
        promote(self.rows, [dict(self.obs, frontage="unconfirmed")])
        self.assertEqual(self.rows[0]["source"], "procedural")
        with self.assertRaises(ValueError):
            promote(self.rows, [dict(self.obs, spread=.07)])
        promote(self.rows, [self.obs])
        self.assertEqual(self.rows[0]["source"], "mapillary")
        with self.assertRaises(ValueError):
            promote(self.rows, [self.obs])
        parts = [dict(material="plaster", color=binary(bytes(16))), dict(material="glass")]
        paint(parts, self.obs)
        self.assertEqual(parts[1], dict(material="glass"))
        self.assertEqual(parts[0]["material"], "brick")
        self.assertEqual(b64decode(parts[0]["color"]), bytes([55, 13, 3, 255])*4)

    def test_checkpoint_replay_and_sealed_promotion(self):
        with TemporaryDirectory() as tmp:
            p = Path(tmp)
            manifest = seal(dict(kind="regional-integration"))
            atomic(p/"integration.json", manifest)
            key = self.key
            rev = manifest["revision"]
            atomic(p/"visibility"/(key+".json"), seal(dict(sector=key, revisionSource=rev, rows=self.rows)))
            atomic(p/"report.json", seal(dict(kind="street-visibility", integration=rev, batches=[[key]],
                sectors=[dict(id=key, targets=1)], totals=dict(targets=1))))
            atomic(p/"simulation"/(key+".json"), dict(buildings=[]))
            tile = dict(id=key, bounds=[0, 0, 256, 256], buildingIds=["house"],
                        assets={k: {"path": k} for k in ("buildings", "streets", "terrain")})
            world = dict(tiles=[tile])
            with patch("regional_playable_survey.catalog", return_value=(world, {}, world)), \
                 patch("regional_playable_survey.checked", side_effect=lambda root, manifest, name: root/name), \
                 patch("regional_playable_survey.measure", return_value=(self.stats, [self.obs], [])) as measure:
                run(p, rev, p, p/"first", 2, "stub")
                run(p, rev, p, p/"second", 2, "stub", resume=p/"first")
                measure.assert_called_once()
                with self.assertRaises(ValueError):
                    run(p, rev, p, p/"foreign", 4, "stub", resume=p/"first")
            report = completed_survey(p/"second", rev, {key: tile})
            self.assertEqual(report, load(p/"first/survey.json"))
            apply_sector(p/"second", report, key, self.rows, set())
            self.assertEqual(self.rows[0]["survey"], self.obs)
            archive(p/"second", p/"survey.json.gz")
            replay = completed_survey(p/"survey.json.gz", rev, {key: tile})
            rows = [dict(wall=self.wall, building="house", source="procedural")]
            apply_sector(p/"survey.json.gz", replay, key, rows, set())
            self.assertEqual(rows, self.rows)
            with self.assertRaises(ValueError):
                completed_survey(p/"second", "other", {key: tile})
