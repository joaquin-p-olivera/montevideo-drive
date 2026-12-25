"""Road exposure, cross-boundary occlusion and measured-only packaging."""
from base64 import b64decode
from unittest import TestCase
from unittest.mock import patch

import numpy as np
from scipy.spatial import cKDTree
import shapely as geo

from regional_playable import binary
from regional_world import encoded
from regional_playable_streets import indexed, measured_layer, ranked, road_samples, recover_shell, shell_patch, visible


def rectangle(x, y, width, length):
    vertices = [[x, 0, -y], [x+width, 0, -y], [x+width, 0, -y-length], [x, 0, -y-length]]
    return np.array(vertices), np.array([[0, 1, 2], [0, 2, 3]])


class StreetVisibility(TestCase):
    def setUp(self):
        self.wall = dict(wallId="a", buildingId="home", baseLocal=[252, 0, -5], right=[0, 0, -1],
                         sizeM=[12, 3], appearanceSource="mapillary", confidence="higher", ranges={"near": [], "far": []})
        self.tile = dict(id="x0_y0", origin=[0, 0, 0], buildingIds=["home"], assets={"buildings":{"sha256":"pin"}})
        self.road = cKDTree([[260, 8], [260, 12], [260, 16]])
        self.empty = geo.STRtree([])

    def test_samples_exclude_walk_and_too_narrow_road(self):
        layers = dict(road=rectangle(0, 0, 50, 50), sidewalk=rectangle(0, 0, 20, 50))
        with patch("regional_playable_streets.primitives", return_value=layers):
            pts = road_samples(b"", [256, 512, 0])
            self.assertTrue(len(pts))
            self.assertTrue((pts[:, 0] > 276).all())
            layers["road"] = rectangle(40, 0, 2, 50)
            self.assertFalse(len(road_samples(b"", [0, 0, 0])))

    def test_two_independent_road_views_across_boundary(self):
        result = visible(self.wall, self.tile["origin"], self.road, self.empty)
        self.assertEqual(result["clearSamples"], 3)
        self.assertTrue(all(x > 256 for x, _ in result["eyesXY"]))
        for points in ([[260, 10]], [[260, 10], [260, 11]], [[246, 8], [246, 12]], [[296, 8], [296, 12]]):
            self.assertIsNone(visible(self.wall, self.tile["origin"], cKDTree(points), self.empty))
        screen = geo.STRtree([geo.box(254, 0, 256, 28)])
        self.assertIsNone(visible(self.wall, self.tile["origin"], self.road, screen))

    def test_deterministic_priority_and_no_procedural_promotion(self):
        other = dict(self.wall, wallId="b", appearanceSource="procedural", confidence="procedural")
        rows = ranked([other, self.wall], self.tile, self.road, self.empty)
        self.assertEqual(rows, ranked([self.wall, other], self.tile, self.road, self.empty))
        self.assertEqual(rows[0]["wall"], "a")
        self.assertIsNone(measured_layer(self.tile, rows[1:], [other], None, None, 1024, far=None))

    def test_budget_never_publishes_partial_shell(self):
        rows = ranked([self.wall], self.tile, self.road, self.empty)
        with patch("regional_playable_streets.primitives", return_value={"home": rectangle(0, 0, 10, 10)}), \
             patch("regional_playable_streets.clip", side_effect=lambda tris, wall: tris[:1]), \
             patch("regional_playable_streets.extract", return_value=[dict(wall="a", position="AAAAAA==", color="AAAAAA==")]):
            self.assertIsNone(measured_layer(self.tile, rows, [self.wall], None, None, 20, far=None))
            self.assertEqual(rows[0]["hold"], "budget")
            self.assertNotIn("selected", rows[0])
            result = measured_layer(self.tile, rows, [self.wall], None, None, 1024, far=None)
            self.assertEqual(result["buildings"][0]["id"], "home")
            self.assertTrue(rows[0]["selected"])
            self.assertNotIn("hold", rows[0])

    def test_indexed_coordinates_round_trip_signed_zero_and_rgba_words(self):
        for count in (256, 257):
            source = np.tile(np.arange(count, dtype="<u4"), 8)
            source[1::count] = 0x80000000
            source[2::count] = 0xff00ffff
            palette, indices = indexed(binary(source.tobytes()))
            words = np.frombuffer(b64decode(palette), "<u4")
            offsets = np.frombuffer(b64decode(indices), "u1" if count == 256 else "<u2")
            self.assertEqual(words[offsets].tobytes(), source.tobytes())
        raw = binary(np.arange(80, dtype="<u4").tobytes())
        self.assertEqual(indexed(raw), raw)

    def test_two_tiers_on_one_owner_and_atomic_rejection(self):
        walls = [dict(self.wall, wallId=k) for k in "abc"]
        # Each successful cut removes one triangle. The last facade has no
        # cheap representation and must leave the remaining shell untouched.
        vertices, faces = rectangle(0, 0, 10, 10)
        faces = np.vstack([faces, faces])
        def parts(lod, ranges, keys):
            key = keys[0]
            count = 1 if lod == "far" and key == "b" else 16
            if key == "c":
                count = 200
            return [dict(wall=key, material="brick", roughness=.82,
                         position=binary(bytes(48*count)), color=binary(bytes(16*count)))]
        rows = ranked(walls, self.tile, self.road, self.empty)
        with patch("regional_playable_streets.primitives", return_value={"home": (vertices, faces)}), \
             patch("regional_playable_streets.clip", side_effect=lambda tris, wall: tris[:-1]), \
             patch("regional_playable_streets.extract", side_effect=parts):
            layer = measured_layer(self.tile, rows, walls, "near", None, 1900, far="far")
        self.assertLessEqual(len(encoded(layer)), 1900)
        self.assertEqual([r.get("lod") for r in rows], ["near", "far", None])
        self.assertEqual([r.get("hold") for r in rows], [None, None, "budget"])
        owner, = layer["buildings"]
        self.assertEqual([p["wall"] for p in owner["parts"]], ["a", "b"])
        self.assertEqual(owner["shell"], "")
        self.assertEqual(owner["removed"], [0, 1])
        self.assertEqual(owner["sourceTriangles"], 4)

    def test_patch_reuses_whole_triangles_and_packs_only_new_fragments(self):
        vertices, faces = rectangle(0, 0, 10, 10)
        cut = vertices[faces].copy()
        cut[0, 1, 0] = 2.5
        delta = shell_patch((vertices, faces), cut)
        self.assertEqual(delta["removed"], [0])
        self.assertEqual(delta["shell"], indexed(binary(cut[:1].astype("<f4").tobytes())))

    def test_unmatched_shell_cannot_be_retried_as_simplified_geometry(self):
        rows = ranked([self.wall], self.tile, self.road, self.empty)
        with patch("regional_playable_streets.primitives", return_value={"home": rectangle(0, 0, 10, 10)}), \
             patch("regional_playable_streets.clip", side_effect=lambda tris, wall: tris) as clipping:
            self.assertIsNone(measured_layer(self.tile, rows, [self.wall], None, None, 4096, far=None))
        self.assertEqual(rows[0]["hold"], "shell")
        self.assertEqual(clipping.call_count, 2)

    def test_recover_only_one_complete_wall_with_small_depth_drift(self):
        wall = dict(baseLocal=[0, 0, 0], right=[1, 0, 0], sizeM=[5, 3])
        surface = np.array([[0, 0, .018], [5, 0, .022], [5, 4, .022], [0, 4, .018]])
        source = surface[[[0, 1, 2], [2, 3, 0]]]
        cut, fit = recover_shell(source, wall)
        self.assertAlmostEqual(fit["offsetM"], .018)
        self.assertAlmostEqual(fit["slope"], .0008)
        self.assertTrue((cut[:, :, 1] >= 3).all())
        self.assertIsNone(recover_shell(source[:1], wall))
        self.assertIsNone(recover_shell(np.concatenate([source, source]), wall))
        self.assertIsNone(recover_shell(source+[0, 0, .01], wall))
