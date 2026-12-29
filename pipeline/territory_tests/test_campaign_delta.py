from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from regional_campaign import atomic, seal
from regional_campaign_delivery import inventory
from regional_campaign_delta import apply, pack
from regional_world import read


class IntegrationDelta(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.base, self.target, self.patch, self.out = [root/key for key in ("old", "new", "patch", "out")]
        for folder in (self.base, self.target):
            shared = dict(indexRevision=folder.name, worldRevision=folder.name)
            for layer in ("pe", "ge", "quality"):
                atomic(folder/(layer+".json"), dict(shared, tiles=[dict(id="a")]))
            atomic(folder/"data/unchanged.json", [1])
            atomic(folder/"data"/(folder.name+".json"), [2])
            manifest = seal(dict(shared, kind="regional-integration", schemaVersion=1,
                                 sectors=["a"], files=inventory(folder)))
            atomic(folder/"integration.json", manifest)
        self.revision = manifest["revision"]

    def test_apply_matches_full_export_including_deletions(self):
        before = inventory(self.base)
        delta = pack(self.base, self.target, self.patch)
        self.assertEqual(delta["reused"], 1)
        self.assertEqual(delta["removed"], ["data/old.json"])
        self.assertEqual(delta["added"], ["data/new.json"])
        self.assertEqual(len(delta["changed"]), 3)
        self.assertFalse((self.patch/"files/data/unchanged.json").exists())
        apply(self.base, self.patch, self.out, self.revision)
        self.assertEqual(inventory(self.out), inventory(self.target))
        self.assertEqual(before, inventory(self.base))

    def test_never_publish_damaged_or_unrelated_patch(self):
        pack(self.base, self.target, self.patch)
        for base, revision in ((self.target, self.revision), (self.base, "stale")):
            with self.assertRaises(ValueError):
                apply(base, self.patch, self.out, revision)
        atomic(self.patch/"files/pe.json", {})
        with self.assertRaisesRegex(ValueError, "Damaged integration"):
            apply(self.base, self.patch, self.out, self.revision)
        self.assertFalse(self.out.exists())

    def test_reject_unsafe_manifest_before_copying(self):
        data = read(self.target/"integration.json")
        del data["revision"]
        data["files"]["../outside"] = "x"
        atomic(self.target/"integration.json", seal(data))
        with self.assertRaisesRegex(ValueError, "Unsafe integration path"):
            pack(self.base, self.target, self.patch)
        self.assertFalse(self.patch.exists())
