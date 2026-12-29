import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import shapely as geo

from regional_campaign import atomic, seal
import regional_campaign_products as products
from regional_incremental import Generation
from regional_world import read


class Products(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.tiles = {sid: dict(id=sid, bounds=[0, 0, 256, 256], origin=[0, 0, 0],
                                assets=dict(streets=dict(sha256="street")),
                                metadata=dict(props=dict(sha256="trees"))) for sid in ("x0_y0", "x1_y0")}
        self.barriers = geo.STRtree([geo.box(100, 100, 102, 102)])

    def test_sidewalk_invalidation_follows_neighborhood_and_clipped_buildings(self):
        def key(recipe="v1", barriers=None, context=None):
            return products.dependencies(self.tiles["x0_y0"], context or sorted(self.tiles), self.tiles,
                                         barriers if barriers is not None else self.barriers, recipe)
        before = key()
        self.assertNotEqual(key("v2"), before)
        self.assertNotEqual(key(context=["x0_y0"]), before)
        self.assertNotEqual(key(barriers=geo.STRtree([])), before)
        self.assertNotEqual(key(barriers=geo.STRtree([geo.box(256.2, 0, 260, 8)])), before)
        self.assertEqual(key(barriers=geo.STRtree([geo.box(300, 300, 310, 310),
                                                   geo.box(100, 100, 102, 102)])), before)
        self.tiles["x1_y0"]["metadata"]["props"]["sha256"] = "other"
        self.assertNotEqual(key(), before)
        props = key()
        self.tiles["x1_y0"]["assets"]["streets"]["sha256"] = "repaved"
        self.assertNotEqual(key(), props)

    def test_damaged_product_rebuilds_only_one_owner(self):
        def walk(name, prior=None):
            out = self.root/name
            out.mkdir()
            cache = products.Sidewalks(out, self.root/"old", prior)
            for sid in self.tiles:
                result = cache.load(sid, sorted(self.tiles), self.tiles, self.barriers)
                cache.save(sid, result or dict(mesh=sid))
            return cache
        old = walk("old")
        prior = dict(walks=old.entries)
        self.assertEqual(walk("intact", prior).hits, 2)
        (old.out/"x0_y0.json").write_bytes(b"broken")
        fresh = walk("updated", prior)
        self.assertEqual(fresh.hits, 1)
        self.assertEqual(fresh.entries, old.entries)
        self.assertEqual(read(fresh.out/"x0_y0.json"), dict(mesh="x0_y0"))

    def test_manifest_must_bind_snapshot_world_index_and_certificate(self):
        folder = self.root/"products"
        snapshot = Generation(folder).finish(dict(revision="r", tiles=[]), dict(revision="i"))
        data = dict(kind="regional-products", schemaVersion=1, certificate="a", walks={},
                    worldRevision="r", indexRevision="i", snapshot=snapshot["revision"])
        atomic(folder/"products.json", seal(data))
        self.assertEqual(products.previous(folder, "a"), data)
        self.assertIsNone(products.previous(folder, "b"))
        for key in ("worldRevision", "indexRevision", "snapshot"):
            atomic(folder/"products.json", seal({**data, key: "other"}))
            self.assertIsNone(products.previous(folder, "a"))
        atomic(folder/"products.json", seal(data))
        atomic(folder/"snapshot.json", {})
        self.assertIsNone(products.previous(folder, "a"))

    @patch.dict(os.environ, GITHUB_REPOSITORY="owner/repo")
    def test_find_only_successful_manual_runs(self):
        def artifact(n):
            return dict(id=n, name="regional-products-"+"a"*64, expired=n == 4, workflow_run=dict(id=n))
        runs = [dict(artifacts=list(map(artifact, range(1, 5))))]
        runs.extend(dict(event="workflow_dispatch", path=".github/workflows/regional-territorial-campaign.yml",
                         conclusion=c) for c in ("failure", "success"))
        with patch("subprocess.check_output", side_effect=[json.dumps(r) for r in runs]):
            self.assertEqual(products.locate("a"*64), 2)
        with patch("subprocess.check_output", side_effect=OSError):
            self.assertIsNone(products.locate("a"*64))
