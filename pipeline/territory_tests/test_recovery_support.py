"""Check cross-sector support, conflict handling and fallback acceptance."""
from pathlib import Path
import tempfile
import unittest

import numpy as np
import shapely as sh

from regional_recovery_acceptance import building_gate, color_gate, export, prop_gate, verify
from regional_recovery_support import samples, supported_solid, trim
from regional_seams import primitives
from regional_urban import write_glb
from world_grid import tile_bounds


def area(i):
    bounds = tile_bounds(i, 0)
    return dict(meta=dict(bounds=bounds, origin=bounds[:2]+[0]), h=np.full((129, 129), 4.),
                road=sh.Polygon(), sidewalk=sh.Polygon())


class Support(unittest.TestCase):
    def setUp(self):
        self.areas = {"x0_y0": area(0), "x1_y0": area(1)}
        _, y, x, _ = tile_bounds(0, 0)
        self.seam = sh.box(x-4, y+1, x+4, y+5)
        self.site = sh.box(x-12, y+1, x-4, y+9)

    def recover(self, site, height=6, obstacles=()):
        return supported_solid(site, height, "x0_y0", obstacles, self.areas.get)

    def test_shared_boundary_mismatch_and_missing_neighbor(self):
        mesh, reason, info = self.recover(self.seam)
        self.assertIsNone(reason)
        self.assertEqual(info["supportTiles"], ["x0_y0", "x1_y0"])
        self.assertEqual(mesh["v"][:, 0].max(), 260)
        self.areas["x1_y0"]["h"][:] = 5
        self.assertEqual(self.recover(self.seam)[1], "unsupported-ground")
        del self.areas["x1_y0"]
        self.assertEqual(self.recover(self.seam)[1], "needs-neighbor-terrain")
        self.assertIsNone(samples(np.array([self.seam.bounds[2:]]), self.areas.values()))

    def test_grade_follows_ring_and_does_not_lower_roof_into_ground(self):
        self.areas["x0_y0"]["h"][:] = np.arange(129)*.7
        mesh, reason, info = self.recover(self.site)
        self.assertIsNone(reason)
        self.assertEqual(info["initialReason"], "unsupported-ground")
        self.assertGreater(np.ptp(mesh["v"][:len(mesh["v"])//2, 1]), 2.)
        self.assertEqual(self.recover(self.site, 2.2)[1], "insufficient-clearance")
        self.areas["x0_y0"]["h"][:] = np.nan
        self.assertEqual(self.recover(self.site)[1], "unsupported-ground")

    def test_neighbor_street_and_small_trim(self):
        x, y, east, north = self.seam.bounds
        other = self.areas["x1_y0"]
        other["road"] = sh.box(east-1, y, east+2, north)
        self.assertEqual(self.recover(self.seam)[1], "footprint-conflict")
        other["road"] = sh.box(east-.08, y, east+2, north)
        mesh, _, info = self.recover(self.seam)
        self.assertAlmostEqual(info["trimmedM2"], .32)
        self.assertLess(mesh["v"][:, 0].max(), 260)
        self.assertIsNone(trim(self.seam, [sh.box(x+2, y+1, x+2.1, y+1.1)]))

    def test_acceptance_rewrites_mixed_supplement_and_pins_hashes(self):
        mesh, reason, info = self.recover(self.site)
        row = dict(id="a", deferred=reason, areaM2=self.site.area, medianHeightM=6,
                   rejections=[dict(reason="implausible-height")], support=info)
        self.assertIsNone(building_gate(row, set()))
        self.assertEqual(building_gate(row, {"a"}), "local-roof")
        self.assertEqual(building_gate(dict(row, support=dict(info, trimmedM2=.1)), set()), "edited-outline")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            write_glb(root/"mixed.glb", [dict(mesh, id=k) for k in ("a", "b")])
            sector = dict(id="x0_y0", origin=self.areas["x0_y0"]["meta"]["origin"], flagged=[],
                          rejected=[row, dict(row, id="b")], supplement="mixed.glb")
            photos = dict(worldRevision="w", revision="p", sectors=[dict(id="x0_y0", recovered=[])])
            result = export(root, [sector], {"x0_y0":[]}, {"b"}, photos, None, "cert", {})
            self.assertEqual(result["totals"]["buildings"], 1)
            path = root/"approved/x0_y0.glb"
            self.assertEqual(set(primitives(path.read_bytes())), {"a"})
            with self.assertRaisesRegex(ValueError, "Untrusted"):
                verify(path.parent, result["revision"], "wrong", "w")
            path.write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "Damaged"):
                verify(path.parent, result["revision"], "cert", "w")


class Evidence(unittest.TestCase):
    def test_only_unsurveyed_trunks_with_large_overlap(self):
        peak = dict(kind="tree", evidence="inferred-lidar-canopy", reviewReason="canopy-peak-not-surveyed-trunk")
        row = dict(preview=dict(visible=False), clearanceM=.2, roadEncroachmentM=.12)
        self.assertIsNone(prop_gate(peak, row))
        self.assertTrue(prop_gate(dict(peak, evidence="municipal-inventory"), row))
        self.assertTrue(prop_gate(peak, dict(row, roadEncroachmentM=.1)))

    def test_distinct_calibrated_photos_and_consistency_required(self):
        appearance = dict(estimatedMaterial="brick", tintSRGB=[.5, .3, .2], confidence="higher")
        wall = dict(wallId="w", endpoints=[[1, 2], [3, 4]], building="b", appearance=appearance)
        observation = dict(wallId="w", endpoints=wall["endpoints"], buildingId="b", **appearance, photos=3,
                           sources=[dict(imageId=i) for i in "123"], rotatedViews=3, spread=.02)
        self.assertIsNone(color_gate(wall, observation))
        for change in (dict(rotatedViews=2), dict(spread=.04), dict(sources=[dict(imageId="1")]*3),
                       dict(confidence="limited")):
            self.assertEqual(color_gate(wall, dict(observation, **change)), "color-review")
        with self.assertRaisesRegex(ValueError, "mismatch"):
            color_gate(wall, dict(observation, buildingId="other"))

    def test_photo_gate_requires_the_right_pass_and_analyzed_images(self):
        from regional_campaign import seal
        appearance = dict(estimatedMaterial="brick", tintSRGB=[.5, .3, .2], confidence="higher")
        wall = dict(wallId="w", endpoints=[[1, 2], [3, 4]], building="b", appearance=appearance)
        observation = dict(wallId="w", endpoints=wall["endpoints"], buildingId="b", **appearance, photos=3,
                           sources=[dict(imageId=i) for i in "123"], rotatedViews=3, spread=.02)
        photos = dict(worldRevision="city", priorRevision="old", revision="p",
                      sectors=[dict(id="A", recovered=[wall])])
        sector = dict(id="A", origin=[0, 0, 0], supplement=None, rejected=[], flagged=[])

        def check(prior, frames):
            proof = seal(dict(worldRevision="city", priorRevision=prior, walls=[observation],
                              tiles=[dict(tile="A", analyzedIds=list(frames))]))
            with tempfile.TemporaryDirectory() as tmp:
                return export(Path(tmp), [sector], {"A":[]}, set(), photos, proof, "cert", {})

        self.assertEqual(check("old", "123")["totals"]["colors"], 1)
        with self.assertRaisesRegex(ValueError, "baseline"):
            check("other", "123")
        with self.assertRaisesRegex(ValueError, "source"):
            check("old", "12")


class IntegratedReview(unittest.TestCase):
    def test_targeted_owner_uses_neighbor_evidence_regardless_of_package_order(self):
        from shapely.geometry import mapping
        from regional_area import write_glb as terrain
        from regional_campaign import atomic, seal
        from regional_recovery import generate
        from regional_world import digest

        with tempfile.TemporaryDirectory() as tmp:
            city = Path(tmp)

            def source(name, data=None):
                if data is not None:
                    atomic(city/name, data)
                return dict(path=name, sha256=digest((city/name).read_bytes()))

            def feature(bid, owner, geometry):
                return dict(id=bid, properties=dict(id=bid, owner=owner, parcel="1", medianHeightM=5),
                            geometry=mapping(geometry))

            write_glb(city/"empty.glb", [])
            terrain(city/"terrain.glb", area(0)["h"])
            assets = dict(streets=source("empty.glb"), terrain=source("terrain.glb"))
            a, b = "x0_y0", "x1_y0"
            _, y, edge, _ = tile_bounds(0, 0)
            cross = feature("cross", a, sh.box(edge-6, y+2, edge+6, y+8))
            adjacent = feature("neighbor", b, sh.box(edge+2, y+4, edge+5, y+7))
            meta = dict(urban=source("urban", dict(ownedBuildings=[
                dict(id="cross", owner=a, status="rejected", lodRejections=[dict(reason="implausible-height")])
            ])), props=source("props", dict(instances=[])))
            tiles = [dict(area(i)["meta"], id=sid, assets=assets, buildingDependencies=[], metadata=meta,
                          buildingIds=[] if i == 0 else ["neighbor"],
                          coverage=dict(terrainTotal=16641, terrainKnown=16641)) for i, sid in enumerate((a, b))]
            world = dict(revision="r", tiles=tiles, regions=[
                dict(tileIds=[b], footprints=source("east", dict(features=[adjacent]))),
                dict(tileIds=[a], footprints=source("west", dict(features=[cross])))])
            photos = seal(dict(kind="regional-photo-recovery", worldRevision="r",
                               sectors=[dict(id=a, recovered=[], pending=[])]))
            original = generate(city, world, "cert", photos, city/"first")
            self.assertEqual(original["approvals"]["held"], {"footprint-conflict": 1})
            clear = feature("neighbor", b, sh.box(edge+12, y+4, edge+15, y+7))
            world["regions"][0]["footprints"] = source("east-clear", dict(features=[clear]))
            result = generate(city, world, "cert", photos, city/"clear")
            self.assertEqual(result["approvals"]["totals"]["buildings"], 1)
            self.assertTrue((city/"clear/approved/x0_y0.glb").is_file())
            (city/"terrain.glb").write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "Damaged terrain"):
                generate(city, world, "cert", photos, city/"damaged")


class ApprovedReference(unittest.TestCase):
    def test_catalog_contains_only_authorized_ids_and_complete_geometry(self):
        import json
        import zipfile

        from regional_campaign import seal
        from regional_rivera import ROOT
        from regional_world import digest, read

        reference = ROOT/"pipeline/reference"
        pilot = read(reference/"rivera/rivera.json")
        with zipfile.ZipFile(reference/"recovery-approved.zip") as bundle:
            manifest = json.loads(bundle.read("manifest.json"))
            self.assertEqual(manifest["certificate"], pilot["certificate"])
            self.assertEqual(manifest["worldRevision"], pilot["worldRevision"])
            self.assertEqual(manifest["revision"], "e1b6f4daa2e3fba9176b6862d8a0a6aa841183784199e126f9690f68a3b37d77")
            self.assertEqual(manifest, seal({k:v for k,v in manifest.items() if k != "revision"}))
            self.assertCountEqual(bundle.namelist(), ["manifest.json", *manifest["files"]])
            buildings, props = [], []
            for tile in manifest["tiles"]:
                self.assertFalse(tile["colors"])
                for item in tile["props"]:
                    self.assertIs(item["visible"], False)
                    props.append(item["id"])
                if not tile["buildings"]:
                    self.assertNotIn("supplement", tile)
                    continue
                path = tile["supplement"]
                data = bundle.read(path)
                self.assertEqual(digest(data), manifest["files"][path])
                meshes = primitives(data)
                self.assertEqual(meshes.keys(), {b["id"] for b in tile["buildings"]})
                buildings.extend(meshes)
            self.assertEqual(len(set(buildings)), len(buildings))
            self.assertEqual(len(set(props)), len(props))
            self.assertEqual((len(buildings), len(props)), (125, 683))
