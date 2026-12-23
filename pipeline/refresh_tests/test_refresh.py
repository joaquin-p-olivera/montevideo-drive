"""Offline contracts for isolated municipal package refreshes."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import regional_municipal as monitor
import regional_refresh as refresh
import regional_refresh_queue as backlog
import regional_refresh_sources as inputs
from regional_world import digest, encoded, read

IDS = ["x0_y0", "x1_y0", "x2_y0", "x3_y0"]
WORLD = dict(regions=[dict(id="west", tileIds=IDS[:2]), dict(id="east", tileIds=IDS[2:])])
URL = "https://imnube.montevideo.gub.uy/share/s/example/content/file.laz"


def row(direct, context=(), key="a"):
    return dict(geometry=key, attributes="x", direct=list(direct), context=list(context))


def layers(key="trees", record=None):
    data = {k: {} for k in inputs.sources.SOURCES}
    if record:
        data[key]["id"] = record
    return data


def save(folder, current, previous=None):
    snapshot, changes, queue = monitor.compare(IDS, "header", current, previous)
    for name, value in zip(("snapshot", "changes", "queue"), (snapshot, changes, queue)):
        (folder/(name+".json")).write_bytes(encoded(value))
    return snapshot


class Selection(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.snapshot = save(self.root, layers())

    def test_no_world_or_network_needed(self):
        for name, current, prior in [("initial", layers(), None), ("unchanged", layers(), self.snapshot),
                                     ("context", layers("permits", row(IDS[:1])), self.snapshot)]:
            save(self.root, current, prior)
            with patch.object(refresh, "assemble") as build:
                result = refresh.run(self.root, self.root/name)
                build.assert_not_called()
            self.assertEqual(result["state"], "no-rebuild")
            self.assertEqual(bool(result["deferred"]), name == "context")

    def queue(self):
        return backlog.accumulate(self.root, *refresh.load_monitor(self.root), "revision", None, 0)

    def test_move_halo_and_deduplication(self):
        prior = save(self.root, layers(record=row([IDS[0]])))
        snap = save(self.root, layers(record=row([IDS[1]], [IDS[2]])), prior)
        state = self.queue()
        selected = backlog.selected(state)
        self.assertFalse(state["deferred"])
        self.assertEqual(set(selected), set(IDS[:3]))
        self.assertEqual(backlog.schedule(WORLD, snap, state, 12)[0], {"west": IDS[:2], "east": IDS[2:]})
        self.assertTrue(backlog.prop_only(IDS[:2], selected))
        selected[IDS[0]].append("lidar")
        self.assertFalse(backlog.prop_only(IDS[:2], selected))

    def test_survey_and_junction_inputs_rebuild_props_only(self):
        current = layers("accessibility", row(IDS[:1]))
        current["crossings"]["a"] = row(IDS[1:2])
        save(self.root, current, self.snapshot)
        state = self.queue()
        self.assertFalse(state["deferred"])
        self.assertEqual(backlog.selected(state), {IDS[0]: ["accessibility"], IDS[1]: ["crossings"]})
        self.assertTrue(backlog.prop_only(IDS[:2], backlog.selected(state)))
        legacy = deepcopy(self.snapshot)
        del legacy["layers"]["accessibility"]
        after = dict(self.snapshot, layers=layers("accessibility", row(IDS[:1])))
        self.assertEqual(backlog.bridge(legacy, after)["sectors"], 0)

    def test_pending_in_same_package_only_blocks_that_package(self):
        old = save(self.root, layers(record=row([IDS[0]])))
        changed = layers("parcels", row(IDS[1:3]))
        pending = save(self.root, changed, old)
        targets, jobs = backlog.schedule(WORLD, pending, self.queue(), 12)
        self.assertEqual(jobs["west"]["status"], "unconfirmed")
        self.assertEqual(targets, {"east": IDS[2:]})
        confirmed = save(self.root, changed, pending)
        self.assertEqual(backlog.schedule(WORLD, confirmed, self.queue(), 12)[0], {"west": IDS[:2]})

    def test_partial_or_overlapping_coverage(self):
        save(self.root, layers(record=row(IDS[:1])), self.snapshot)
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            backlog.schedule(WORLD, dict(self.snapshot, tiles=IDS[:1]), self.queue(), 12)
        with self.assertRaisesRegex(ValueError, "Overlapping"):
            backlog.schedule(dict(regions=WORLD["regions"]*2), self.snapshot, self.queue(), 12)

    def test_tampered_or_mixed_scan(self):
        for filename in ("snapshot", "queue", "changes"):
            save(self.root, layers(record=row(IDS[:1])), self.snapshot)
            path = self.root/(filename+".json")
            path.write_bytes(encoded(dict(read(path), revision="wrong")))
            with self.assertRaises(ValueError):
                refresh.load_monitor(self.root)
        save(self.root, layers(record=row(IDS[:1])), self.snapshot)
        path = self.root/"changes.json"
        path.write_bytes(encoded(monitor.seal("regional-municipal-changes", snapshot="other")))
        with self.assertRaisesRegex(ValueError, "Mismatched"):
            refresh.load_monitor(self.root)

    def test_budget_defers_whole_package(self):
        save(self.root, layers(record=row(IDS[:1])), self.snapshot)
        (self.root/"world.json").write_bytes(encoded(WORLD))
        dest = self.root/"result"
        with patch.object(refresh.archive, "verify_world"), patch.object(refresh, "assemble") as build:
            refresh.run(self.root, dest, self.root, "revision", limit=1)
            build.assert_not_called()
        report = read(dest/"refresh.json")
        self.assertEqual(report["jobs"]["west"]["tiles"], IDS[:2])
        self.assertEqual(report["jobs"]["west"]["status"], "budget")
        self.assertEqual(report["state"], "pending")
        self.assertFalse((dest/"candidate.zip").exists())

    def test_wfs_drift_stops_packaging(self):
        def fetch(key, bounds):
            if key == "lamps":
                return [dict(id="a", properties={}, geometry=dict(type="Point", coordinates=[580050, 6140100]))]
            return []
        with patch.object(inputs.sources, "fetch", fetch), self.assertRaisesRegex(ValueError, "lamps"):
            inputs.acquire(self.snapshot, IDS, [], self.root/"wfs")

    def test_staged_lidar_must_match_both_bytes_and_catalog(self):
        bounds = [580010, 6140010, 580200, 6140200]
        sheet = dict(id="sheet", bounds=bounds, url=URL)
        catalog = dict(sheets=[sheet], sheetCount=1)
        body = b"header".ljust(375, b".") + b"tail"
        record = dict(direct=IDS[:1], context=[], geometry=digest(encoded(bounds)), link=digest(encoded(URL)),
                      bytes=len(body), sha256=digest(body[:375]))
        self.snapshot["layers"]["lidar"] = {"sheet": record}

        def download(sheet, path, opener):
            path.write_bytes(body)
            return "downloaded"

        def stage():
            return inputs.stage(self.snapshot, IDS[:1], catalog, self.root)

        with patch.object(inputs.lidar, "download", download):
            self.assertEqual(stage()[1], {"sheet": digest(body)})
            self.snapshot["lidarMode"] = "full"
            with self.assertRaisesRegex(ValueError, "LiDAR changed"):
                stage()
            record["sha256"] = digest(body)
            stage()
            sheet["url"] += ".new"
            with self.assertRaisesRegex(ValueError, "catalog changed"):
                stage()


class Geometry(unittest.TestCase):
    def setUp(self):
        surface = dict(triangles=4, droppedTrianglesMissingTerrain=0)
        coverage = dict(terrainTotal=20, terrainKnown=20, buildings=1, props=3,
                        surfaces={"road": surface, "sidewalk": dict(surface)})
        self.old = dict(id=IDS[0], index=[0, 0], bounds=[], origin=[], buildingIds=["b1"],
                        assets={"props": "old", "buildings": "b"}, coverage=coverage)

    def test_asset_and_identity_deltas(self):
        changed = deepcopy(self.old)
        changed["buildingIds"] = ["b2"]
        changed["assets"]["buildings"] = "new"
        delta = refresh.compare_tile(self.old, changed)
        self.assertEqual(delta["removedBuildings"], ["b1"])
        self.assertEqual(delta["addedBuildings"], ["b2"])
        self.assertEqual(delta["changedAssets"], ["buildings"])
        self.assertFalse(delta["failures"])

    def test_geometry_regression_and_changed_frame(self):
        changed = deepcopy(self.old)
        changed["coverage"].update(terrainKnown=19, buildings=0, props=0)
        changed["coverage"]["surfaces"]["road"]["triangles"] = 0
        changed["coverage"]["surfaces"]["sidewalk"]["droppedTrianglesMissingTerrain"] = 2
        delta = refresh.compare_tile(self.old, changed)
        self.assertEqual(len(delta["failures"]), 5)
        with self.assertRaisesRegex(ValueError, "moved"):
            refresh.compare_tile(self.old, dict(changed, index=[1, 0]))

    def test_prop_only_refresh_rejects_unrelated_mesh_drift(self):
        base = dict(regions=[dict(id="west", revision="a", tileIds=IDS[:1])], tiles=[self.old])
        after = deepcopy(base)
        after["tiles"][0]["assets"]["buildings"] = "changed"
        with patch.object(refresh, "compare_package", return_value=dict(rejected=0)), \
             patch.object(refresh, "object_delta", return_value={}):
            delta = refresh.compare(None, base, None, after, {"west": IDS[:1]}, {IDS[0]: ["trees"]})
            self.assertFalse(delta["passed"])
            self.assertEqual(delta["failures"], [[IDS[0], "non-prop-asset-changed"]])

    def test_height_change_and_prop_diagnostics(self):
        tile = dict(self.old, metadata={"urban": {"path": "urban"}, "props": {"path": "props"}})
        with tempfile.TemporaryDirectory() as tmp:
            before, after = Path(tmp)/"old", Path(tmp)/"new"
            for folder, height, added in [(before, 4, []), (after, 5.5, [dict(id="extra", kind="lamp")])]:
                folder.mkdir()
                (folder/"urban").write_bytes(encoded(dict(ownedBuildings=[dict(id="b1", heightM=height)])))
                (folder/"props").write_bytes(encoded(dict(instances=[
                    dict(id="p", kind="tree", positionXY=[height, 0]),
                    dict(id="snap", kind="lamp", positionXY=[4, 0], worldPosition=[height, 0, 0]),
                    dict(id="fixed", kind="lamp", positionXY=[height, 0], worldPosition=[4, 0, height]),
                    *added])))
            delta = refresh.object_delta(before, tile, after, tile)
            self.assertEqual(delta, dict(sharedBuildings=1, maxHeightDifferenceM=1.5,
                                         addedProps={"lamp": 1}, removedProps={}, movedProps=2))

    def test_frozen_revision_and_package_bounds(self):
        base = dict(regions=[dict(id="west", revision="a", tileIds=IDS)], tiles=[])
        for field in (dict(revision="b"), dict(tileIds=IDS[1:])):
            after = deepcopy(base)
            after["regions"][0].update(field)
            with self.assertRaises(ValueError):
                refresh.compare(None, base, None, after, {})

    def test_failed_geometry_cannot_publish_archive(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with patch.object(refresh.lidar, "fetch_catalog"), patch.object(refresh, "compose", return_value={"revision": "new"}), \
                 patch.object(refresh.archive, "verify_world"), patch.object(refresh, "compare", return_value={"passed": False}), \
                 patch.object(refresh.archive, "pack") as pack:
                with self.assertRaisesRegex(ValueError, "regression"):
                    refresh.validate(root, {}, [], root, {}, {}, {}, root/"combined")
                pack.assert_not_called()
                self.assertFalse(read(root/"combined/comparison.json")["passed"])
