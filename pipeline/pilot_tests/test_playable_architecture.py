"""Architectural detail uses spare space and never displaces a measured facade."""
from base64 import b64decode
from copy import deepcopy
from unittest import TestCase

from regional_playable_architecture import OPENING, attach, recipe, display_bay
from regional_world import encoded


class StreetArchitecture(TestCase):
    def setUp(self):
        self.bay = dict(kind="window", status="procedural", rectM=[1, .91, 1.5, 1.39])
        self.wall = dict(wallId="w", baseLocal=[4, 3, 1], right=[0, 0, -1], sizeM=[8, 7],
                         architecture=dict(balustrade="iron", accentSRGB=[.2, .5, 1], corniceCourses=3),
                         reverseAlong=True, openings=[self.bay])
        self.owner = dict(id="b", parts=[dict(wall="w", lod="far"), dict(wall="w", lod="far")])
        self.layer = dict(buildings=[self.owner])
        self.rows = [dict(wall="w")]
        self.hint = dict(commercePermit=True)

    def test_preserve_candidate_and_apply_fitted_plane_once(self):
        self.bay.update(status="candidate", feature="balcony", inset="steel")
        plan, stats = recipe(self.wall, 0, dict(offsetM=.02, slope=-.001), ("w", 0))
        self.assertEqual(plan["plane"], [4.02, 3, 1, -.001, -1, 8, 7])
        self.assertEqual(OPENING.unpack(b64decode(plan["bays"])), (5500, 910, 1500, 1390, 128, 0, 0, 56))
        self.assertEqual(stats, {"candidate": 1, "window": 1})

    def test_balcony_lowers_the_sill_preserving_the_head(self):
        self.bay.update(rectM=[1, 4, 1.5, 1.39], nearRectM=[1, 3.12, 1.5, 2.27],
                        feature="balcony", inset="transom")
        plan, _ = recipe(self.wall, 0, None, None)
        self.assertEqual(OPENING.unpack(b64decode(plan["bays"]))[:6], (5500, 3120, 1500, 2270, 5, 3))

    def test_store_requires_permit_space_and_matching_access(self):
        self.bay.update(feature="shopfront", nearRectM=[1, .23, 1.5, 2.07])
        self.assertIsNone(display_bay([self.wall], dict(commercePermit=False)))
        self.assertIsNone(display_bay([self.wall], dict(self.hint, access=dict(wallId="elsewhere"))))
        _, stats = recipe(self.wall, 0, None, None)
        self.assertFalse(stats["shopfront"])
        self.assertEqual(display_bay([self.wall], self.hint), ("w", 0))
        self.wall["openings"].append(dict(self.bay, status="candidate", rectM=[1, 2.59, 1, 1]))
        self.assertIsNone(display_bay([self.wall], self.hint))

    def test_two_plans_use_exact_remainder_without_mutating_source_parts(self):
        other = dict(self.wall, wallId="side")
        self.owner["parts"].append(dict(wall="side", lod="far"))
        self.rows.append(dict(wall="side"))
        frozen = deepcopy(self.layer)
        args = self.rows, [self.wall, other], {"b": self.hint}
        counts = attach(self.layer, *args, 4096)
        self.assertEqual((counts["walls"], counts["shopfront"]), (2, 1))
        self.assertEqual([p["slot"] for p in self.owner["architecture"]], [0, 2])
        self.assertEqual(self.owner["parts"], frozen["buildings"][0]["parts"])
        limit = len(encoded(self.layer))
        for budget, expected in ((limit, 2), (limit-1, 1), (len(encoded(frozen)), 0)):
            layer = deepcopy(frozen)
            rows = [dict(wall="w"), dict(wall="side")]
            stats = attach(layer, rows, *args[1:], budget)
            self.assertEqual((stats["walls"], stats["deferred"]), (expected, 2-expected))
            self.assertLessEqual(len(encoded(layer)), budget)
            self.assertEqual(sum("architecture" in r for r in rows), expected)
            if not expected:
                self.assertEqual(layer, frozen)

    def test_near_and_legacy_walls_are_unchanged(self):
        del self.wall["architecture"]
        self.owner["parts"].append(dict(wall="other", lod="near"))
        self.assertFalse(attach(self.layer, self.rows, [self.wall], {}, 4096))
        self.assertNotIn("architecture", self.owner)
