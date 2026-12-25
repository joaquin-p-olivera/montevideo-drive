from pathlib import Path
import tempfile
import unittest

from regional_campaign import atomic, seal
from regional_reconstruction_stream import assemble
from regional_world import digest, read


class NearStream(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.manifest = dict(revision="integration", worldRevision="world")
        self.pe = dict(tiles=[dict(id=key, origin=[0, 0, 0],
                              assets={name: dict(sha256=key) for name in ("buildings", "terrain", "streets")})
                              for key in ("x0_y0", "x0_y1")])

    def part(self, name, key, apply=False):
        folder = self.root/name
        folder.mkdir()
        row = dict(sector=key, status="unchanged")
        if apply:
            (folder/key).mkdir()
            model = "a"*24
            path = model+".glb"
            (folder/key/path).write_bytes(b"model")
            patch = seal(dict(kind="regional-near-patch", inspectionOnly=True, integration="integration",
                              sector=key, origin=[0, 0, 0], additions=[model], walls=[], attribution=["source"],
                              assets={path: digest(b"model")}))
            atomic(folder/key/"package.json", patch)
            row.update(status="applied", package=patch["revision"], accepted=[model])
        index = seal(dict(kind="regional-near-map", integration="integration", inspectionOnly=True, results=[row]))
        atomic(folder/"map.json", index)
        return folder, index["revision"]

    def test_independent_order_and_coverage(self):
        parts = [self.part("a", "x0_y0", True), self.part("b", "x0_y1")]
        outputs = [self.root/name for name in ("forward", "reverse")]
        pins = [assemble(self.root, self.manifest, self.pe, groups, ["x0_y0", "x0_y1"], dest)
                for groups, dest in zip((parts, parts[::-1]), outputs)]
        self.assertEqual(pins[0], pins[1])
        index = read(outputs[0]/"stream.json")
        self.assertEqual([r["id"] for r in index["tiles"]], ["x0_y0"])
        self.assertEqual(index["tiles"][0]["attribution"], ["source"])

    def test_reject_duplicate_or_missing_owners_and_corrupted_assets(self):
        part = self.part("a", "x0_y0", True)
        for i, parts in enumerate(([part], [part, part])):
            with self.assertRaises(ValueError):
                assemble(self.root, self.manifest, self.pe, parts, ["x0_y0", "x0_y1"], self.root/str(i))
        next((part[0]/"x0_y0").glob("*.glb")).write_bytes(b"tampered")
        with self.assertRaisesRegex(ValueError, "Damaged"):
            assemble(self.root, self.manifest, self.pe, [part], ["x0_y0"], self.root/"invalid")

    def test_focused_layer_preserves_wall_attributes_and_embedded_textures(self):
        from regional_reconstruction_budget import wall_attributes
        from regional_reconstruction_mesh import facades
        original = dict(wallId="owner", openings=[], material="concrete", baseLocal=[1., 0., -2.],
                        right=[1., 0., 0.], sizeM=[3., 4.], tintSRGB=[.5, .4, .3])
        extra = dict(original, wallId="neighbor", material="brick")
        all_bytes, _, all_ranges = facades([extra, original])
        focused, _, ranges = facades([original])
        self.assertLess(len(focused), len(all_bytes))
        before = wall_attributes(all_bytes, all_ranges, ["owner"])
        self.assertEqual(before, wall_attributes(focused, ranges, ["owner"]))
        changed, _, altered = facades([dict(original, tintSRGB=[.9]*3)])
        self.assertNotEqual(before, wall_attributes(changed, altered, ["owner"]))
