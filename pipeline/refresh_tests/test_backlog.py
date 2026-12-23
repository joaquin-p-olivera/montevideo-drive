"""Multi-scan replay with real monitor artifacts and isolated GIS test doubles."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import regional_refresh as refresh
from regional_world import digest, encoded, read
from test_refresh import IDS, WORLD, layers, row, save


class Replay(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.world = self.root/"world"
        self.world.mkdir()
        world = deepcopy(WORLD)
        for region in world["regions"]:
            region["sourceCatalog"] = {"path": "metadata/"+region["id"]}
        (self.world/"world.json").write_bytes(encoded(world))
        self.calls = []
        self.source_failures = set()
        self.geometry_failures = set()
        self.validations = []
        for obj, name, action in [
            (refresh.archive, "verify_world", None), (refresh.archive, "pack", self.pack),
            (refresh.archive, "restore", self.restore), (refresh.lidar, "fetch_catalog", None),
            (refresh.inputs, "rebuild", self.rebuild), (refresh, "validate", self.validate),
        ]:
            stub = patch.object(obj, name, side_effect=action)
            stub.start()
            self.addCleanup(stub.stop)
        self.initial = save(self.root, layers())

    def rebuild(self, snapshot, region, catalog, cache, dest, roofer, *, reuse):
        name = region["id"]
        self.calls.append(name)
        if name in self.source_failures:
            raise TimeoutError("temporary WFS failure")
        dest.mkdir()
        return {}

    def validate(self, root, world, parts, stage, targets, selected, checksums, report):
        # A partial result must never use another failed package's assets.
        self.assertEqual(set(targets), {n for n, p in parts if p.name.startswith("rebuilt-")})
        self.validations.append(list(targets))
        if self.geometry_failures.intersection(targets):
            raise ValueError("invalid seam")
        dest = stage/"world"
        dest.mkdir()
        (dest/"world.json").write_bytes(encoded(dict(world, applied=world.get("applied", [])+list(targets))))
        return digest((dest/"world.json").read_bytes()), {
            tile: {"assets": ["props"]} for tiles in targets.values() for tile in tiles}

    def pack(self, source, dest, revision):
        body = (source/"world.json").read_bytes()
        dest.write_bytes(body)
        return dict(revision=revision, sha256=digest(body))

    def restore(self, path, dest, revision):
        body = path.read_bytes()
        self.assertEqual(digest(body), revision)
        dest.mkdir()
        (dest/"world.json").write_bytes(body)

    def replay(self, name, previous=None, scan=1, limit=12, revision="base"):
        return refresh.run(self.root, self.root/name, self.world, revision, limit=limit,
                           previous=self.root/previous if previous else None, scan=scan)

    def test_realistic_lamp_hold_does_not_stop_container_then_releases(self):
        prior = save(self.root, layers("lamps", row(IDS[:1])))
        current = layers("containers", row(IDS[2:3]))
        current["lamps"]["moved"] = row(IDS[1:2])
        pending = save(self.root, current, prior)
        first = self.replay("one")
        self.assertEqual(first["state"], "partial")
        self.assertEqual(first["jobs"]["west"]["blockedBy"], IDS[:1])
        self.assertEqual(self.calls, ["east"])
        second = self.replay("retry", "one")
        self.assertEqual(second["state"], "pending")
        self.assertEqual(second["candidate"], first["candidate"])
        self.assertEqual(self.calls, ["east"])
        save(self.root, current, pending)
        final = self.replay("two", "retry", scan=2)
        self.assertEqual(final["remaining"], {})
        self.assertEqual(self.calls, ["east", "west"])
        self.assertEqual(read(self.root/"two/candidate.zip")["applied"], ["east", "west"])
        history = read(self.root/"two/backlog.json")["history"]
        self.assertEqual([e["status"] for e in history[IDS[1]]],
                         ["observed", "unconfirmed", "unconfirmed", "validated"])
        self.assertTrue(history[IDS[3]][0]["companion"])
        self.assertEqual(history[IDS[3]][0]["changes"]["assets"], ["props"])
        self.assertEqual(history[IDS[1]][-1]["revision"], final["candidate"]["revision"])
        self.assertNotIn("applied", read(self.world/"world.json"))

    def test_transient_failure_retries_on_unchanged_scan(self):
        self.source_failures.add("east")
        current = layers(record=row(IDS))
        first = save(self.root, current, self.initial)
        result = self.replay("one")
        self.assertEqual(result["jobs"]["east"]["phase"], "rebuild")
        self.assertEqual(result["jobs"]["west"]["status"], "validated")
        self.source_failures.clear()
        save(self.root, current, first)
        self.assertEqual(self.replay("two", "one", scan=2)["state"], "candidate")
        replay = self.replay("three", "two", scan=2)
        self.assertEqual(replay["state"], "no-rebuild")
        self.assertEqual(self.calls, ["east", "west", "east"])
        self.assertEqual(read(self.root/"three/candidate.zip")["applied"], ["west", "east"])

    def test_combination_failure_isolates_bad_package_in_either_order(self):
        save(self.root, layers(record=row(IDS)), self.initial)
        for bad, good in [("west", "east"), ("east", "west")]:
            self.geometry_failures = {bad}
            result = self.replay(bad)
            self.assertEqual(result["jobs"][bad]["phase"], "validation")
            self.assertEqual(result["jobs"][good]["status"], "validated")
            self.assertEqual(read(self.root/bad/"candidate.zip")["applied"], [good])
        self.assertEqual(self.calls, ["east", "west"]*2)

    def test_all_failed_and_failed_pack_do_not_acknowledge_work(self):
        self.geometry_failures = {"west", "east"}
        save(self.root, layers(record=row(IDS)), self.initial)
        result = self.replay("bad")
        self.assertFalse((self.root/"bad/candidate.zip").exists())
        self.assertEqual(set(result["remaining"]), set(IDS))
        self.geometry_failures.clear()
        with patch.object(refresh.archive, "pack", side_effect=OSError), self.assertRaises(OSError):
            self.replay("interrupted", "bad")
        self.assertFalse((self.root/"interrupted/backlog.json").exists())
        self.assertEqual(self.replay("retry", "bad")["state"], "candidate")

    def test_age_impact_cost_and_whole_package_budget(self):
        current = layers(record=row(IDS[2:3]))
        current["parcels"]["a"] = row(IDS[:1])
        first = save(self.root, current, self.initial)
        a = self.replay("one", limit=2)
        self.assertEqual(a["targets"], {"east": IDS[2:]})
        self.assertEqual(a["jobs"]["west"]["status"], "budget")
        current["trees"]["other"] = row(IDS[2:])
        save(self.root, current, first)
        b = self.replay("two", "one", scan=2, limit=2)
        self.assertEqual(b["targets"], {"west": IDS[:2]})
        self.assertEqual(self.replay("three", "two", scan=2, limit=2)["remaining"], {})

    def test_retry_cannot_starve_previously_skipped_work(self):
        save(self.root, layers(record=row(IDS[:2], IDS[2:3])), self.initial)
        self.source_failures.add("west")
        first = self.replay("one", limit=2)
        self.assertEqual(first["jobs"]["west"]["status"], "failed")
        self.assertEqual(first["jobs"]["east"]["status"], "budget")
        second = self.replay("two", "one", scan=2, limit=2)
        self.assertEqual(second["jobs"]["east"]["status"], "validated")
        self.assertEqual(second["jobs"]["west"]["status"], "budget")

    def test_inspection_does_not_advance_the_checkpoint(self):
        save(self.root, layers(record=row(IDS)), self.initial)
        self.replay("first", limit=2)
        path = self.root/"first/backlog.json"
        before = path.read_bytes()
        plan = refresh.run(self.root, self.root/"plan", revision="base", inspect_only=True,
                           previous=self.root/"first", scan=2)
        self.assertEqual(plan["state"], "needs-candidate")
        self.assertEqual(before, path.read_bytes())
        self.assertFalse((self.root/"plan/backlog.json").exists())

    def test_migrate_previously_deferred_junctions_once(self):
        save(self.root, layers("crossings", row(IDS[:1])), self.initial)
        with patch.object(refresh.backlog, "REBUILD", refresh.backlog.REBUILD - {"crossings"}):
            first = self.replay("old")
        self.assertEqual(first["deferred"], {IDS[0]: ["crossings"]})
        resumed = self.replay("resumed", "old", scan=2)
        self.assertFalse(resumed["deferred"])
        self.assertEqual(self.calls, ["west"])
        self.replay("again", "resumed", scan=3)
        self.assertEqual(self.calls, ["west"])

    def test_layer_union_and_deferred_work_survive_restarts(self):
        current = layers("lamps", row(IDS[:1], IDS[1:2]))
        current["permits"]["p"] = row(IDS[:1])
        old = save(self.root, current, self.initial)
        self.replay("one", limit=1)
        current["parcels"]["a"] = row(IDS[:1])
        current["lamps"]["other"] = row(IDS[1:2])
        save(self.root, current, old)
        result = self.replay("two", "one", scan=2, limit=1)
        self.assertEqual(result["remaining"][IDS[0]], ["lamps", "parcels"])
        self.assertEqual(result["deferred"], {IDS[0]: ["permits"]})
        work = read(self.root/"two/backlog.json")["pending"][IDS[1]]
        self.assertEqual(work["context"], [])
        self.assertEqual(work["direct"], ["lamps"])

    def test_recover_missed_scan_without_losing_old_location(self):
        old = save(self.root, layers(record=row(IDS[:1])), self.initial)
        self.replay("old")
        rows = layers(record=row(IDS[2:3], key="moved"))
        intermediate = save(self.root, rows, old)
        save(self.root, rows, intermediate)
        result = self.replay("caught-up", "old", scan=3)
        self.assertEqual(result["source"], "recovered")
        self.assertEqual(set(result["targets"]), {"east", "west"})

    def test_promotion_requires_exact_revision(self):
        save(self.root, layers(record=row(IDS)), self.initial)
        original = self.replay("one")
        with self.assertRaisesRegex(ValueError, "Unrelated"):
            self.replay("wrong", "one", revision="unrelated")
        result = self.replay("approved", "one", revision=original["candidate"]["revision"])
        self.assertIsNone(result["candidate"])
        self.assertEqual(result["state"], "no-rebuild")

    def test_reject_out_of_order_or_tampered_checkpoints(self):
        save(self.root, layers(record=row(IDS)), self.initial)
        self.replay("one", scan=3)
        with self.assertRaisesRegex(ValueError, "Stale"):
            self.replay("stale", "one", scan=2)
        folder = self.root/"one"
        for name in ("candidate.zip", "snapshot.json", "backlog.json"):
            path = folder/name
            body = path.read_bytes()
            path.write_bytes(b"{}" if name.endswith(".zip") else encoded(dict(read(path), revision="wrong")))
            with self.assertRaises(ValueError):
                self.replay("tampered", "one", scan=3)
            path.write_bytes(body)
