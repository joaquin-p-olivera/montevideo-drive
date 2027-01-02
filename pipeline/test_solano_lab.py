"""Offline lab contract. Run from pipeline with python -m unittest test_solano_lab."""

import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

import stage_solano_lab as lab
from regional_world import GRID, LAYERS, VERTICAL, digest, encoded, read, tile_bounds


def tile(y):
    bounds = tile_bounds(1, y)
    sha = "a" * 64
    asset = {"sha256": sha, "path": f"assets/{sha}.glb", "bytes": 32}
    return {
        "id": f"x1_y{y}",
        "index": [1, y],
        "origin": bounds[:2] + [0],
        "bounds": bounds,
        "assets": dict.fromkeys(LAYERS, asset),
        "buildingIds": [],
        "buildingDependencies": [],
        "missingBuildingReferences": [],
    }


class LabTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.path = self.root / "world.json"
        self.out = self.root / "solano.json"
        self.content = {
            "schemaVersion": 1,
            "kind": "regional-world",
            "axes": "GLB east, up, -north",
            "verticalReference": VERTICAL,
            "grid": GRID,
            "tiles": [tile(-9), tile(-8)],
        }
        self.revision = self.write(self.content)

    def write(self, content):
        revision = digest(encoded(content))
        self.path.write_bytes(encoded({**content, "revision": revision}))
        return revision

    def reject(self, revision):
        before = self.path.read_bytes()
        self.out.write_bytes(b"previous")
        with self.assertRaises(ValueError):
            lab.stage(self.root, revision)
        self.assertEqual(self.out.read_bytes(), b"previous")
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(set(self.root.iterdir()), {self.path, self.out})

    def test_one_row_deterministic(self):
        before = self.path.read_bytes()
        record = read(lab.REFERENCE)
        expected = encoded(
            {
                "revision": self.revision,
                "references": [{**record, "tileXY": [189.4, 199.4]}],
            }
        )
        for _ in range(2):
            self.assertEqual(lab.stage(self.root, self.revision), self.out)
            self.assertEqual(self.out.read_bytes(), expected)
            self.assertEqual(self.path.read_bytes(), before)

    def test_revision_and_canonical_bytes(self):
        self.reject("0" * 64)
        raw = self.path.read_bytes()
        self.path.write_bytes(raw.replace(b'"bytes":32', b'"bytes":33'))
        self.reject(self.revision)
        self.path.write_bytes(b'{"kind":"regional-world",' + raw[1:])
        self.reject(self.revision)

    def test_repinned_catalog_still_must_match_lab(self):
        for mutation in (
            lambda w: w["tiles"].pop(0),
            lambda w: w["tiles"].append(tile(-9)),
            lambda w: w["grid"].update(processingHaloMeters=59),
            lambda w: w["tiles"][0]["bounds"].__setitem__(0, 580255),
            lambda w: w["tiles"][0]["assets"].pop("props"),
        ):
            with self.subTest(mutation=mutation):
                content = deepcopy(self.content)
                mutation(content)
                self.reject(self.write(content))

    def test_no_output_on_incompatible_catalog_or_symlink(self):
        with self.assertRaises(ValueError):
            lab.stage(self.root, "0" * 64)
        self.assertFalse(self.out.exists())
        before = self.path.read_bytes()
        self.out.symlink_to(self.path)
        with self.assertRaises(ValueError):
            lab.stage(self.root, self.revision)
        self.assertTrue(self.out.is_symlink())
        self.assertEqual(self.path.read_bytes(), before)

    def test_changed_source_or_altitude(self):
        original = read(lab.REFERENCE)
        for changed in (
            {**original, "source": {**original["source"], "revision": "b" * 40}},
            {**original, "heightM": 1},
        ):
            with tempfile.TemporaryDirectory() as tmp:
                source = Path(tmp) / "reference.json"
                source.write_bytes(encoded(changed))
                with patch.object(lab, "REFERENCE", source):
                    self.reject(self.revision)
