"""Estimated facade patches must never replace evidence or damage a shared owner."""
from copy import deepcopy
from unittest import TestCase

import numpy as np

from regional_playable_streets import estimated_layer
from regional_world import encoded


class StreetEstimates(TestCase):
    def setUp(self):
        self.tile = dict(id="sector", origin=[0, 0, 0], assets={"buildings": {"sha256": "mesh"}})
        self.wall = dict(wallId="side", buildingId="b", sizeM=[4, 3], baseLocal=[0, 0, 0],
                         right=[1, 0, 0], reverseAlong=False, material="brick", tintSRGB=[.1, .3, .5],
                         architecture=dict(typology="patio-house", accentSRGB=[.4, .2, .1], corniceCourses=3),
                         openings=[dict(kind="window", status="procedural", rectM=[1, .91, 1.5, 1.39])])
        self.row = dict(wall="side", building="b", source="procedural")
        points = np.array([[0, 0, 0], [4, 0, 0], [4, 3, 0], [0, 3, 0],
                           [0, 0, 5], [4, 0, 5], [4, 3, 5], [0, 3, 5]], dtype=float)
        faces = np.array([[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7], [2, 3, 7], [2, 7, 6]])
        self.meshes = {"b": (points, faces)}
        self.hints = {"b": dict(commercePermit=True)}

    def pack(self, budget=4096, admitted=None):
        row = self.row.copy()
        packet, counts = estimated_layer(self.tile, [row], [self.wall], self.meshes, admitted or {},
                                          self.hints, budget, "measured" if admitted else None)
        return row, packet, counts

    def test_mixed_owner_preserves_earlier_cuts_and_stays_in_queue(self):
        vertices, faces = self.meshes["b"]
        shared = vertices[faces[[0, 1, 4, 5]]]
        frozen = shared.copy()
        row, packet, counts = self.pack(admitted={"b": shared})
        self.assertEqual(packet["measuredSha256"], "measured")
        self.assertEqual(packet["buildings"][0]["removed"], [0, 1, 2, 3])
        self.assertEqual(row["estimate"]["typology"], "patio-house")
        self.assertEqual(row["source"], "procedural")
        self.assertNotIn("selected", row)
        self.assertEqual(counts["sharedBuildings"], 1)
        self.assertFalse(counts["shopfront"])
        np.testing.assert_array_equal(shared, frozen)

    def test_packet_limit_includes_all_metadata_and_is_reproducible(self):
        original = deepcopy(self.wall)
        row, packet, counts = self.pack()
        self.assertEqual(counts["shopfront"], 1)
        self.assertEqual(row["estimate"]["shopBasis"], "parcel-permit")
        self.assertEqual(packet["buildings"][0]["removed"], [0, 1])
        self.assertIsNone(packet["measuredSha256"])
        self.assertEqual(self.pack(len(encoded(packet)))[1], packet)
        rejected, absent, counters = self.pack(len(encoded(packet))-1)
        self.assertEqual((rejected["estimateHold"], absent, counters["budget"]), ("budget", None, 1))
        self.assertNotIn("estimate", rejected)
        self.assertEqual(original, self.wall)

    def test_missing_backing_never_suppresses_original_shell(self):
        self.wall["baseLocal"][2] = 2
        row, packet, counts = self.pack()
        self.assertEqual((row["estimateHold"], packet, counts["shell"]), ("shell", None, 1))

    def test_survey_wins_over_estimation(self):
        self.row.update(source="mapillary", selected=True)
        with self.assertRaisesRegex(ValueError, "Invalid estimated wall"):
            self.pack()

    def test_fold_recovery_requires_a_real_shared_seam(self):
        from regional_playable_streets import fit_fold, recover_shell

        corners = np.array([[0, 0, -.011], [1, 0, -.024], [4, 0, -.018]])
        top = corners+[0, 3, 0]
        mesh = np.vstack((corners, top, [0, 3, -4]))[[[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4], [3, 4, 6]]]
        self.assertIsNone(recover_shell(mesh, self.wall))
        _, fit = recover_shell(mesh, self.wall, allow_fold=True)
        np.testing.assert_allclose(fit["fold"], [1, -.024, -.013, .002])
        self.assertLess(fit["errorM"], 1e-6)
        # A spanning triangle cannot be represented by these same two planes.
        self.assertIsNone(fit_fold(np.array([[0, 1, 4]]), np.array([[-.011, -.024, -.018]]), 4))
        mesh[0, 1, 2] += .012
        self.assertIsNone(recover_shell(mesh, self.wall, allow_fold=True))
