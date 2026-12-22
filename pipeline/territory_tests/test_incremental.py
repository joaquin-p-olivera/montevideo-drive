"""Exercise real sector dependencies, estimates, neighborhood assignments and dual-LOD exports."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from shapely.geometry import box

import regional_campaign as campaign
import regional_fronts as fronts
from regional_fronts_geometry import Scene
import regional_incremental as incremental
from regional_world import GRID, digest, encoded, read
import world_grid as grid


class Incremental(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.world = self.root/"world"
        self.world.mkdir()
        self.buildings, self.rows, self.tiles, self.photos = {}, {}, [], []
        # Three measured houses near the eastern edge vote on a fourth across
        # the street. The last sector is too far away to receive these votes.
        for ix in range(4):
            sid = grid.tile_id(ix, 0)
            bounds = grid.tile_bounds(ix, 0)
            rows = self.rows[sid] = []
            for offset in ([220, 230, 240] if ix == 0 else [100 if ix == 2 else 5]):
                x, y = bounds[0]+offset, bounds[1]+40
                bid = f"building-{ix}-{offset}"
                self.buildings[bid] = (dict(owner=sid, id=bid, heightM=5.), box(x, y, x+6, y+6))
                ends = [[float(x), float(y)], [float(x+6), float(y)]]
                wall = dict(endpoints=ends, wallId=digest(encoded([bid, ends]))[:24],
                            baseM=0., heightM=5., planeErrorM=.01, reverseAlong=False)
                rows.append(dict(id=bid, fronts=[wall], excluded={}))
                if ix == 0:
                    self.photos.append(dict(wall, buildingId=bid, confidence="higher", frontage="likely-street",
                                            estimatedMaterial="brick", tintSRGB=[.6, .5, .4]))
            assets = {k: dict(sha256=k) for k in ("terrain", "buildings", "streets", "props")}
            self.tiles.append(dict(id=sid, index=[ix, 0], bounds=bounds, origin=[*bounds[:2], 0],
                                   assets=assets, metadata=dict(urban=dict(sha256="urban")),
                                   buildingIds=[r["id"] for r in rows]))
        self.ids = [t["id"] for t in self.tiles]

    def generate(self, name, previous=None, selected=None):
        world = campaign.seal(dict(tiles=self.tiles))
        campaign.atomic(self.world/"world.json", world)
        prior = campaign.seal(dict(kind="regional-wall-observations", worldRevision=world["revision"],
                                   crs=GRID["crs"], schemaVersion=1, walls=self.photos, tiles=[dict(tile=self.ids[0])]))
        evidence = self.root/"observations.json"
        campaign.atomic(evidence, prior)
        out = self.root/name
        cache = self.root/previous/"incremental" if previous else None
        owners = {bid: self.buildings[bid] for tile in self.tiles for bid in tile["buildingIds"]}
        with patch("regional_archive.verify_world"), patch("regional_facades.owned", return_value=owners), \
                patch.object(Scene, "inspect", side_effect=lambda tile, _: deepcopy(self.rows[tile["id"]])) as inspect:
            result = incremental.generate(self.world, world["revision"], evidence, out, selected or self.ids, cache)
            self.assertEqual(inspect.call_count, result["layers"]["geometry"]["rebuilt"])
        return result

    def assert_output_equal(self, a, b):
        def hashes(folder):
            return {p.relative_to(folder): digest(p.read_bytes()) for p in folder.rglob("*")
                    if p.is_file() and p.name != "changes.json"}
        self.assertEqual(hashes(self.root/a), hashes(self.root/b))

    def test_photo_changes_cross_sector_boundary_and_match_cold_run(self):
        self.generate("original")
        self.photos.pop()
        result = self.generate("update", "original")
        layers = result["layers"]
        self.assertEqual(layers["geometry"]["reused"], 4)
        self.assertEqual(layers["architecture"]["reused"], 4)
        self.assertEqual(layers["finishes"]["reasons"], {"x0_y0": ["local"], "x1_y0": ["neighbors"]})
        self.assertEqual(set(layers["meshes"]["reasons"]), {"x0_y0", "x1_y0"})
        self.generate("cold")
        self.assert_output_equal("update", "cold")
        self.assertEqual(read(self.root/"original/index/index.json")["totals"]["measuredTints"], 3)
        self.assertEqual(read(self.root/"update/index/index.json")["totals"]["measuredTints"], 2)
        with patch("regional_fronts_preview.modules", side_effect=AssertionError("unexpected mesh preparation")):
            replay = self.generate("replay", "update")
        self.assertTrue(all(v["rebuilt"] == 0 for v in replay["layers"].values()))
        self.assert_output_equal("update", "replay")

    def test_street_change_crosses_visibility_halo_but_props_do_not(self):
        self.generate("old", selected=self.ids[:1])
        self.tiles[1]["assets"]["streets"]["sha256"] = "new-road"
        self.tiles[3]["assets"]["props"]["sha256"] = "new-props"
        report = self.generate("new", "old", self.ids[:1])
        self.assertEqual(report["changedAssets"], {"x1_y0": ["streets"], "x3_y0": ["props"]})
        self.assertEqual(set(report["layers"]["geometry"]["reasons"]), set(self.ids[:3]))
        # The mocked mesh inspection produced the same supported walls.
        self.assertEqual(report["layers"]["meshes"]["reused"], 1)
        self.generate("clean", selected=self.ids[:1])
        self.assert_output_equal("new", "clean")

    def test_damage_is_local_and_an_unsealed_snapshot_is_refused(self):
        self.generate("before", selected=self.ids[:1])
        cache = self.root/"before/incremental"
        (cache/"geometry/x2_y0.json").write_bytes(b"wrong")
        (cache/"meshes/x0_y0-far.glb").unlink()
        layers = self.generate("after", "before", self.ids[:1])["layers"]
        self.assertEqual(layers["geometry"]["reasons"], {"x2_y0": ["damaged"]})
        self.assertEqual(layers["meshes"]["reasons"], {"x0_y0": ["damaged"]})
        self.assertEqual(layers["finishes"]["reused"], 4)
        snapshot = read(cache/"snapshot.json")
        snapshot["worldRevision"] = "different"
        campaign.atomic(cache/"snapshot.json", snapshot)
        with self.assertRaisesRegex(ValueError, "Invalid incremental"):
            self.generate("failed", "before")
        self.assertFalse((self.root/"failed").exists())

    def test_recipe_change_and_preview_scope_are_independent(self):
        self.generate("old", selected=self.ids[:1])
        recipe = incremental.recipe
        with patch.object(incremental, "recipe", side_effect=lambda k: "changed" if k == "meshes" else recipe(k)):
            report = self.generate("new", "old", self.ids[:2])
        self.assertEqual(report["layers"]["meshes"]["reasons"], {"x0_y0": ["recipe"], "x1_y0": ["new"]})
        self.assertEqual(report["layers"]["geometry"]["reused"], 4)
        with self.assertRaisesRegex(ValueError, "distinct"):
            self.generate("duplicate", "old", [self.ids[0]]*2)

    def test_archived_diagnostic_compatibility_is_exactly_scoped(self):
        previous = read(Path(fronts.__file__).parent/"reference/territory/front-index.json")["recipe"]
        with patch.object(fronts, "geometry_recipe", return_value="7e94689bec3e391c163653b7a0b51f17f5672cbdae137a451a00985d60ba8daa"):
            self.assertTrue(fronts.compatible_geometry(previous))
            self.assertFalse(fronts.compatible_geometry("f"*64))
        with patch.object(fronts, "geometry_recipe", return_value="future"):
            self.assertTrue(fronts.compatible_geometry("future"))
            self.assertFalse(fronts.compatible_geometry(previous))

    def test_added_sector_only_affects_its_neighbors(self):
        extra = self.tiles.pop()
        self.generate("small", selected=self.ids[:1])
        self.tiles.append(extra)
        report = self.generate("large", "small", self.ids[:1])
        self.assertEqual(report["added"], ["x3_y0"])
        self.assertEqual(report["layers"]["geometry"]["reasons"], {"x2_y0": ["scene"], "x3_y0": ["new"]})
        self.assertEqual(report["layers"]["architecture"]["reused"], 3)
        self.assertEqual(report["layers"]["finishes"]["reused"], 3)
