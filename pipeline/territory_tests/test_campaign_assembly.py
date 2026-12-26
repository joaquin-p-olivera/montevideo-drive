import gzip
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from regional_campaign import seal
from regional_campaign_assembly import attach, filter_props, frontages, incoming_links, resolve, review_sources
from regional_campaign_plan import batches, members, owner_priorities
from regional_world import digest, encoded, glb_json, read

REFERENCE = Path(__file__).resolve().parents[1]/"reference"


class Neighbors(unittest.TestCase):
    def test_prefer_eligible_owners_without_crossing_the_boundary(self):
        rows = {(x, 0): dict(id=f"x{x}_y0", sourceSheets=["a"]) for x in (-2, -1, 1, 2)}
        ref = dict(id="b", owner="x2_y0")
        world = dict(tiles=[dict(missingBuildingReferences=[ref, ref, dict(id="a", owner="x3_y0")])])
        demand = owner_priorities(world, rows)
        self.assertEqual(demand, {(2, 0): 1})
        self.assertEqual(members(batches(rows, {(0, 0)}, 2, 2, preferred=demand)[0]), ["x1_y0", "x2_y0"])

    def test_incoming_links_exclude_older_neighbors_and_the_new_cores(self):
        deps = [dict(tile="new", ids=["b1", "b2"]), dict(tile="other", ids=["c"])]
        rows = [dict(id="old", buildingDependencies=deps), dict(id="new", buildingDependencies=deps[1:])]
        self.assertEqual(incoming_links(rows, {"new"}),
                         [dict(tile="old", owner="new", id=k) for k in ("b1", "b2")])

    def test_retained_catalog_owners_resolve_once(self):
        with gzip.open(REFERENCE/"rivera/world.json.gz") as f:
            world = json.load(f)
        with zipfile.ZipFile(REFERENCE/"recovery-approved.zip") as z:
            manifest = json.loads(z.read("manifest.json"))
        tiles = {t["id"]: t for t in world["tiles"]}
        deps, resolved, pending = resolve(tiles, manifest)
        self.assertEqual((len(deps), len(resolved), len(pending)), (9, 10, 711))
        actual = [(sid, ref["tile"], bid) for sid, links in deps.items() for ref in links for bid in ref["ids"]]
        self.assertCountEqual(actual, [(r["tile"], r["owner"], r["id"]) for r in resolved])
        owner = next(r for r in manifest["tiles"] if r["buildings"])
        tiles[owner["id"]]["buildingIds"].append(owner["buildings"][0]["id"])
        with self.assertRaisesRegex(ValueError, "ownership"):
            resolve(tiles, manifest)

    def test_never_hide_surveyed_objects(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            tree = dict(owner="a", id="t", kind="tree", evidence="municipal-inventory",
                        reviewReason="canopy-peak-not-surveyed-trunk")
            row = dict(id="a", props=[dict(id="t", visible=False)])
            with self.assertRaisesRegex(ValueError, "Unsafe"):
                filter_props(root, row, [tree])
            item = dict(tree, evidence="inferred-lidar-canopy")
            asset = filter_props(root, row, [item])
            self.assertNotIn("nodes", glb_json((root/asset["path"]).read_bytes()))
            self.assertNotIn("visible", item)
            with self.assertRaisesRegex(ValueError, "Missing"):
                filter_props(root, row, [])

    def test_untrusted_catalog_is_not_applied(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with zipfile.ZipFile(REFERENCE/"recovery-approved.zip") as z:
                z.extractall(root/"recovery/approved")
            catalog = read(root/"recovery/approved/manifest.json")
            with self.assertRaisesRegex(ValueError, "Untrusted"):
                attach(root, dict(revision=catalog["worldRevision"]), catalog["certificate"],
                       dict(approvals=dict(revision="stale")), [], {})


class FrontageReview(unittest.TestCase):
    def test_provider_failure_retries_only_that_provider(self):
        calls = []

        def probe(provider, *args):
            calls.append(provider)
            retry = provider == "commons" and calls.count(provider) == 1
            return dict(status="unavailable" if retry else "ok", checkedUTC="today", references=[])

        sid = "x-7_y3"
        walls = {sid: {"a": dict(appearance=None, endpoints=[[0, 0], [1, 0]], building="b")}, "x-6_y3": {}}
        index = dict(observationRevision="o", revision="i", worldRevision="w")
        evidence = dict(revision="o", walls=[], tiles=[dict(tile=sid, recoveryViews=dict(pending={"a": "single-sample"}))])
        with tempfile.TemporaryDirectory() as folder, patch("regional_completion_sources.probe", probe):
            root = Path(folder)
            report = review_sources(root, walls, index, set(walls), evidence)
            self.assertCountEqual(calls, ["commons", "commons", "panoramax"])
            self.assertEqual(report["queriedOwners"], 1)
            data = read(root/"sources/frontages.json")
            row = next(s for s in data["sectors"] if s["id"] == sid)["fronts"][0]
            self.assertEqual((row["buildingId"], row["missing"], row["alongGridBearingDeg"]), ("b", "single-sample", 90))
            self.assertTrue(data["reviewOnly"])
            self.assertFalse(walls[sid]["a"]["appearance"])

    def test_continuous_outage_defers_only_the_unavailable_service(self):
        from regional_completion_sources import scan
        ids = ["x-7_y3", "x-6_y3", "x-5_y3"]

        def probe(provider, *args):
            return dict(status="unavailable" if provider == "commons" else "ok", checkedUTC="today")

        with tempfile.TemporaryDirectory() as folder, patch("regional_completion_sources.probe", probe):
            rows = scan(seal(dict(test=True)), ids, Path(folder), 12, max_failures=2)
            self.assertEqual([rows[s]["commons"]["status"] for s in ids], ["unavailable", "unavailable", "deferred"])
            self.assertTrue(all(r["panoramax"]["status"] == "ok" for r in rows.values()))

    def test_bind_color_to_geometry_and_keep_weak_evidence_separate(self):
        appearance = dict(estimatedMaterial="concrete", tintSRGB=[.1, .2, .3], confidence="limited")
        wall = dict(appearance=appearance, endpoints=[[0, 0], [0, 1]], building="b")
        photo = dict(appearance, wallId="a", buildingId="b", endpoints=wall["endpoints"], sources=[])
        self.assertEqual(frontages({"a": wall}, {"a": photo}, {})[0]["colorReview"], "color-review")
        with self.assertRaisesRegex(ValueError, "mismatch"):
            frontages({"a": wall}, {"a": dict(photo, buildingId="another")}, {})

    def test_rivera_sample_traces_to_real_owners(self):
        sample = read(REFERENCE/"rivera-frontages.json")
        self.assertEqual(sample, seal({k: v for k, v in sample.items() if k != "revision"}))
        with gzip.open(REFERENCE/"rivera/world.json.gz") as f:
            world = json.load(f)
        self.assertEqual(sample["worldRevision"], world["revision"])
        tiles = {t["id"]: t for t in world["tiles"]}
        self.assertEqual({b["localId"] for b in sample["buildings"]}, {597, 879, 977, 1320})
        for b in sample["buildings"]:
            self.assertIn(b["proposedId"], tiles[b["owner"]]["buildingIds"])
            for row in b["frontsInsidePilot"]:
                self.assertEqual(bool(row["mapillary"]), bool(row["confidence"]))

    def test_union_replay_binds_each_measurement_or_gap_to_one_front(self):
        sample = read(REFERENCE/"union-frontages.json")
        self.assertEqual(sample, seal({k: v for k, v in sample.items() if k != "revision"}))
        self.assertTrue(sample["reviewOnly"])
        rows = [r for t in sample["sectors"] for r in t["fronts"]]
        self.assertEqual(len(rows), 245)
        self.assertEqual(len({r["wallId"] for r in rows}), len(rows))
        for row in rows:
            self.assertEqual(row["wallId"], digest(encoded([row["buildingId"], row["endpoints"]]))[:24])
            self.assertNotEqual(bool(row.get("missing")), bool(row.get("mapillary")))
        measured = [r for r in rows if r.get("mapillary")]
        self.assertEqual(len(measured), 14)
        self.assertEqual(sum(r["colorReview"] is None for r in measured), 6)
