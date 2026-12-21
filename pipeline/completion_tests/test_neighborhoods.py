from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
from shapely import STRtree, box

import regional_fronts_preview as preview
import regional_neighborhoods as local
import regional_pbr_trim as trim
from regional_campaign import atomic, seal
from regional_completion import Building
from regional_neighborhood_map import Geography, REFERENCE
from regional_world import read


def segment(x, y, end_x, end_y):
    return dict(endpoints=[[x, y], [end_x, end_y]])


def wall(key):
    return dict(buildingId="house", wallId=key, baseLocal=[0, 0, 0], right=[1, 0, 0], sizeM=[7., 6.],
                material="brick", tintSRGB=[.7,.5,.3], appearanceSource="mapillary", reverseAlong=False,
                openings=[dict(status="candidate", imageIds=["1", "2"], kind="window", rectM=[.4, .9, 1., 1.3]),
                          dict(status="procedural", kind="window", rectM=[3., .91, 1.3, 1.45]),
                          dict(status="procedural", kind="window", rectM=[3., 4., 1.3, 1.45])])


class Assignment(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.geo = Geography(read(REFERENCE))

    def test_complete_catalog(self):
        self.assertEqual(set(self.geo.names("neighborhoods")), set(local.BY_CODE))
        self.assertEqual(sum(map(len, local.GROUPS.values())), 62)
        self.assertEqual(set(self.geo.names("areas")), set(local.AREAS))
        self.assertEqual(self.geo.names("neighborhoods")["9"], "BUCEO")
        self.assertEqual(self.geo.names("areas")["REUS_N"], "Reus Norte")

    def test_missing_area_fails_even_if_resealed(self):
        geo = read(REFERENCE)
        del geo["revision"]
        geo["areas"]["rows"].pop()
        with self.assertRaisesRegex(ValueError, "heritage inventory"):
            Geography(seal(geo))

    def test_rejoin_collinear_only(self):
        spans = [segment(0, 0, 6, .001), segment(12, 0, 6, .001),
                 segment(12, 0, 12, 7), segment(13, 0, 19, 0)]
        self.assertEqual(local.frontage(spans), (12., (6., 0.)))
        self.assertEqual(local.frontage(spans[::-1]), (12., (6., 0.)))
        spans.append(segment(6, .001, 6, 3))
        self.assertEqual(local.frontage(spans), (7., (12., 3.5)))

    def test_boundaries_and_overlay(self):
        zones = STRtree([box(0,0,10,10), box(10,0,20,10)]), [dict(code="9"), dict(code="48")]
        areas = STRtree([box(13,0,20,10)]), [dict(code="REUS_N")]
        owner = Building("a", (0, 0), 4., 6., "house", None)
        with patch.dict(self.geo.layers, neighborhoods=zones, areas=areas):
            def plan(x):
                return local.assign(owner, [segment(x-1, 5, x+1, 5)], self.geo)
            self.assertEqual(plan(4)["context"], "coastal")
            self.assertEqual(plan(10)["location"], "boundary")
            self.assertIsNone(plan(10)["neighborhood"])
            self.assertEqual(plan(12)["context"], "mixed")
            self.assertEqual(plan(17)["context"], "reus")
            self.assertEqual(plan(17)["neighborhood"], "48")
            self.assertEqual(plan(25)["location"], "outside")

    def test_ambiguous_overlay_keeps_neighborhood(self):
        owner = Building("a", (0,0), 6., 5., "house", None)
        hits = dict(neighborhoods=["1"], areas=["CV", "18J"])
        with patch.object(self.geo, "locate", return_value=hits):
            result = local.assign(owner, [segment(0,0,6,0)], self.geo)
            self.assertEqual(result["context"], "old-port")
            self.assertEqual(result["areas"], hits["areas"])

    def test_geometry_precedes_district(self):
        for i in range(100):
            high = Building(str(i), (0,0), 7., 39., "tower", None)
            self.assertIn(local.choose(high, "reus"), ("slab-tower", "balcony-tower"))
            narrow = Building(str(i), (0,0), 5., 6., "house", None)
            self.assertNotEqual(local.choose(narrow, "industrial"), "warehouse-front")

    def test_reject_stale_and_modified_data(self):
        geo = read(REFERENCE)
        geo["areas"]["rows"].pop()
        with self.assertRaises(ValueError):
            Geography(geo)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"plans.json"
            data = seal(dict(kind="regional-neighborhood-architecture", schemaVersion=1, crs=local.GRID["crs"],
                             indexRevision="old", mapRevision=self.geo.revision))
            atomic(path, data)
            with self.assertRaisesRegex(ValueError, "Stale"):
                local.checked(path, dict(revision="latest"))


class Detailing(unittest.TestCase):
    def test_consistent_across_panels_and_protect_measurements(self):
        plans = {"house": dict(typology="reus-row", neighborhood="48", areas=["REUS_N"])}
        tiles = [dict(id="x0_y0", walls=[wall("a"), wall("b")])]
        copy = deepcopy(tiles)
        stats = preview.prepare(tiles, {}, False, plans)
        self.assertEqual(stats["typology-reus-row"], 1)
        self.assertEqual(stats["mapillaryTint"], 2)
        for w in tiles[0]["walls"]:
            self.assertEqual(w["openings"][0], wall("a")["openings"][0])
            self.assertEqual(w["tintSRGB"], [.7,.5,.3])
            self.assertEqual(w["material"], "brick")
            self.assertIsNone(w["architecture"]["shopBasis"])
            self.assertEqual(w["architecture"]["typology"], "reus-row")
        preview.prepare(copy, {}, False, plans)
        self.assertEqual(copy, tiles)
        a, b = tiles[0]["walls"]
        self.assertEqual(a["architecture"], b["architecture"])

    def test_parcel_hint_gates_only_one_shop(self):
        tiles = [dict(id="x0_y0", walls=[wall("a"), wall("b")])]
        with patch.object(preview.context, "acquire", return_value=([], [])), \
                patch.object(preview.context, "resolve", return_value={"house": dict(commercePermit=True)}):
            stats = preview.prepare(tiles, {}, True, {"house": dict(typology="deco-block")})
        self.assertEqual(stats["procedural-shopfront"], 1)
        self.assertEqual(tiles[0]["walls"][0]["architecture"]["shopBasis"], "parcel-permit")

    def test_insets_have_orthogonal_axes_and_fit_recess(self):
        for treatment in local.TREATMENTS.values():
            faces = []
            def front(material, x, y, w, h, depth, sides=0):
                self.assertTrue(0 <= x < x+w <= .7 and 0 <= y < y+h <= 1.001)
                self.assertGreaterEqual(depth-sides, -.13)
                faces.append((x,y))
            def quad(material, start, u, v):
                self.assertAlmostEqual(np.dot(u, v), 0.)
                self.assertGreater(np.cross(u,v)[2], 0)
                for point in (start, np.add(start,u), np.add(start,v), np.add(np.add(start,u),v)):
                    self.assertTrue(0 <= point[0] <= .7 and 0 <= point[1] <= 1)
            trim.inset(front, quad, treatment.inset, None, None, 0., 0., .7, 1.)
            self.assertTrue(faces)
