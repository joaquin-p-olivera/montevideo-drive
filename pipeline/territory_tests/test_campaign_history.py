from pathlib import Path
import tempfile
import unittest

import numpy as np

from regional_area import write_glb
from regional_campaign import atomic, seal
from regional_campaign_history import evidence, verify_replay
from regional_campaign_terrain import interpolate, recover
from regional_seams import primitives
from regional_world import digest


class History(unittest.TestCase):
    def test_recipe_migration_requires_exact_replay_and_keeps_new_revision(self):
        original = dict(recipe="old", tiles=[dict(id="A", sha256="a")], observationRevision="photo")
        expected = seal(original)["revision"]
        current = seal(dict(original, recipe="new"))
        verify_replay(current, current["revision"], "other")
        verify_replay(current, expected, "old")
        self.assertEqual(current, seal(dict(original, recipe="new")))
        for change in (dict(tiles=[dict(id="A", sha256="b")]), dict(observationRevision="other")):
            with self.assertRaisesRegex(ValueError, "History index drift"):
                verify_replay(seal(dict(original, recipe="new", **change)), expected, "old")
        with self.assertRaisesRegex(ValueError, "History index drift"):
            verify_replay(current, expected, "unrelated")
        with self.assertRaisesRegex(ValueError, "Invalid rebuilt"):
            verify_replay(dict(current, revision=expected), expected, "old")

    def test_resume_checks_checkpoint_and_preserves_measurements_and_attempts(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            baseline = dict(worldRevision="w", tiles=[], revisitHistory=["3"],
                            walls=[dict(wallId="front", sources=[dict(imageId="4")])])
            path = root/"observations.json"
            atomic(path, baseline)
            atomic(root/"integration.json", seal(dict(kind="regional-integration", certificate="c",
                   worldRevision="w", files={path.name: digest(path.read_bytes())})))
            self.assertEqual(evidence(root, "c", baseline), baseline)
            with self.assertRaisesRegex(ValueError, "Mismatched"):
                evidence(root, "other", baseline)
            with self.assertRaisesRegex(ValueError, "Loss"):
                evidence(root, "c", dict(baseline, revisitHistory=["1", "3"]))
            with self.assertRaisesRegex(ValueError, "Loss"):
                evidence(root, "c", dict(baseline, walls=[dict(wallId="front", sources=[])]))
            atomic(path, {})
            with self.assertRaisesRegex(ValueError, "Damaged"):
                evidence(root, "c", baseline)


class Terrain(unittest.TestCase):
    def test_open_or_deep_void_stays_unknown(self):
        self.assertEqual(interpolate({(0, 0)}, {(1, 0): 4}), {})
        holes = {(i, j) for i in range(13) for j in range(13)}
        ring = {(i, j): 5 for i in range(-1, 14) for j in range(-1, 14)}
        self.assertEqual(interpolate(holes, ring), {})

    def test_shared_edge_has_one_solution_and_preserves_known_samples(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            tiles = {}
            for i in (0, 1):
                grid = np.full((129, 129), 2.+i*2, dtype="<f4")
                grid[:, 128*(1-i)] = 3
                grid[15, 128*(1-i)] = np.nan
                path = root/f"{i}.glb"
                write_glb(path, grid)
                tiles[str(i)] = dict(index=[i, 0], coverage=dict(terrainKnown=16640, terrainTotal=16641),
                                     assets=dict(terrain=dict(path=path.name, sha256=digest(path.read_bytes()))))
            patches = recover(root, tiles, root)
            for sid, patch in patches.items():
                edge = 128*(1-int(sid))
                self.assertEqual(patch["interpolatedXY"], [[edge, 15]])
                vertices, _ = primitives((root/patch["path"]).read_bytes())["terrain"]
                self.assertEqual(vertices[15*129+edge, 1], 3)
                self.assertEqual(vertices[1, 1], 2+int(sid)*2)
                self.assertEqual(digest((root/(sid+".glb")).read_bytes()), patch["sourceSha256"])
