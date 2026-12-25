import unittest
from copy import deepcopy
from unittest.mock import patch
from pathlib import Path
import tempfile

import numpy as np

from regional_campaign import seal
from regional_reconstruction import evaluate, validated
from regional_reconstruction_fit import proposal
from regional_reconstruction_gate import verdict
from regional_reconstruction_mesh import street
from regional_world import glb_json
from regional_pilot_vision import REVISION


class Reconstruction(unittest.TestCase):
    def setUp(self):
        self.photo = np.zeros((80, 100, 3), np.uint8)
        self.photo[:, 40:] = 180
        mask = np.ones(self.photo.shape[:2], bool)
        self.photos = {k: (self.photo, mask, mask) for k in ("1", "2")}
        self.before = {k: self.photo+24 for k in self.photos}
        self.after = {k: self.photo for k in self.photos}
        self.edit = dict(kind="facade", id="w", fitImage="1", validationImages=["2"])

    def test_projected_improvement_needs_a_second_camera(self):
        def decide(after):
            return verdict(self.edit, self.photos, self.photos, self.before, after)["decision"]
        self.assertEqual(decide(self.after), "accepted")
        self.assertEqual(decide({"1": self.photo, "2": self.before["2"]}), "insufficient-independent-support")
        self.assertEqual(decide({"1": self.photo+28, "2": self.photo}), "view-regression")

    def test_rejected_variant_cannot_contaminate_next_evaluation(self):
        calls = []

        def render(page, frames, enabled):
            calls.append(set(enabled))
            return self.after if "w" in enabled else self.before
        with tempfile.TemporaryDirectory() as tmp, patch("regional_reconstruction.capture", render):
            root = Path(tmp)
            for key in ("w", "b"):
                (root/(key+".glb")).write_bytes(b"fixture")
            decisions = evaluate(None, root, root, self.photos, self.photos,
                                 [dict(self.edit, id="b"), self.edit], {"base-b", "base-w"})
            self.assertEqual(calls[-1], {"base-b", "w"})
            self.assertEqual(decisions[-1]["decision"], "accepted")
            self.assertTrue((root/"rejected/b.glb").exists())
            self.assertTrue((root/"accepted/w.glb").exists())

    def test_generate_all_four_neutral_models(self):
        frames = {"1": dict(pose=dict(position=[5, 2, 1])), "2": dict(pose=dict(position=[3, 2, 1]))}
        for kind in ("sign", "signal", "crossing", "curb-ramp"):
            item = dict(id="x", kind=kind, position=[4, 8, 4], groundZ=1, spanM=.8, support=["1/0", "2/0"])
            doc = glb_json(street(item, [0, 0, 0], frames))
            self.assertTrue(doc["meshes"][0]["primitives"])
            self.assertGreater(doc["accessors"][0]["count"], 3)

    def test_color_material_and_bounded_width_are_reversible(self):
        wall = dict(wallId="w", material="plaster", tintSRGB=[.6]*3, sizeM=[5, 4],
                    openings=[dict(rectM=[1, 1, 1, 1])])
        original = deepcopy(wall)
        samples = [("1", (200, np.array([.6, .3, .2]), {0: 1.1})), ("2", (170, None, {}))]
        edit, result = proposal(wall, samples)
        self.assertEqual(wall, original)
        self.assertEqual(edit["material"], "brick")
        self.assertNotEqual(wall["tintSRGB"], result["tintSRGB"])
        self.assertEqual(result["openings"][0]["nearRectM"], [.95, 1, 1.1, 1])

    def test_reject_stale_or_mismatched_evidence(self):
        tile = dict(id="x0_y0", origin=[0, 0, 0])
        report = seal(dict(kind="regional-pilot", inspectionOnly=True, integration="abc",
                           sector=tile["id"], origin=tile["origin"], modelRevision=REVISION,
                           location=dict(crs="EPSG:5382", landmarks=[]),
                           frames=[dict(imageId="1", rectifiedHash="fixture")]))
        self.assertEqual(list(validated(report, "abc", tile, 1)), ["1"])
        with self.assertRaisesRegex(ValueError, "Mismatched"):
            validated(report, "def", tile, 1)
        report["frames"][0]["imageId"] = "2"
        with self.assertRaisesRegex(ValueError, "Mismatched"):
            validated(report, "abc", tile, 1)

    def test_clip_backing_wall_only_and_retain_roof_strip(self):
        from regional_reconstruction_shell import clip
        backing = np.array([[[0., 0., 0.], [4, 0, 0], [0, 4, 0]], [[0., 4., 0.], [4, 0, 0], [4, 4, 0]]])
        wall = dict(baseLocal=[1, 0, 0], right=[1, 0, 0], sizeM=[2, 3])
        result = clip(backing, wall)
        area = np.cross(result[:, 1]-result[:, 0], result[:, 2]-result[:, 0])[:, 2]/2
        self.assertTrue((area > 0).all())
        self.assertAlmostEqual(area.sum(), 10., places=5)
        distant = backing+[0, 0, .2]
        np.testing.assert_array_equal(distant, clip(distant, wall))

    def test_reverse_along_and_near_override(self):
        from regional_reconstruction_fit import local_rect
        entry = dict(rectM=[1, 1, 2, 2], nearRectM=[1.5, 1, 2.2, 2])
        rect = local_rect(dict(reverseAlong=True, sizeM=[8, 4]), entry)
        self.assertAlmostEqual(rect[0], 4.3)

    def test_reject_improving_ramp_in_the_middle_of_a_road(self):
        from shapely import box
        from regional_reconstruction_surface import check
        road, walk = box(-10, -10, 10, 0), box(-10, 0, 10, 3)
        ramp = dict(kind="curb-ramp", position=[0, -6.31, 0], support=["1/0", "2/0"])
        ramp["surface"] = check(ramp, [0, 0], road, walk)
        self.assertAlmostEqual(ramp["surface"]["sidewalkDistanceM"], 6.31)
        decision = verdict(ramp, self.photos, self.photos, self.before, self.after)
        self.assertEqual(decision["decision"], "surface-mismatch")
        ramp["position"] = [0, 0, 0]
        self.assertTrue(check(ramp, [0, 0], road, walk)["compatible"])

    def test_posts_and_crossings_require_compatible_surfaces(self):
        from shapely import box
        from regional_reconstruction_surface import check
        road = box(-10, -3, 10, 3)
        walk = box(-10, 3, 10, 6).union(box(-10, -6, 10, -3))
        for kind in ("sign", "signal"):
            post = dict(kind=kind, position=[0, 0, 2])
            self.assertFalse(check(post, [0, 0], road, walk)["compatible"])
            post["position"] = [0, 3.004, 2]
            self.assertGreater(check(post, [0, 0], road, walk)["postOffsetXY"][1], .05)
        crossing = dict(kind="crossing", position=[0, 0, 0])
        self.assertTrue(check(crossing, [0, 0], road, walk)["compatible"])
        self.assertFalse(check(crossing, [0, 0], road, box(-10, 3, 10, 6))["compatible"])
