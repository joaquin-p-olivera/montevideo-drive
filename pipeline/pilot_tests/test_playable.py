import base64
from pathlib import Path
import tempfile
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

import numpy as np
import shapely as geo

from regional_campaign import seal, atomic
from regional_pbr_glb import Sector
from regional_pilot import guarded_poses
from regional_pilot_views import alternate_views, border_views, revisit
from regional_mapillary import Panorama
from regional_pilot_vision import rectify
from regional_reconstruction import references
from regional_world import digest
from regional_playable import extract, export_tile
from regional_reconstruction_surface import check
from test_location import frame, GROUND, ORIGIN


class Recovery(TestCase):
    def test_border_requires_supported_inward_ray(self):
        images = {str(i): dict(id=str(i), xy=xy, computed_compass_angle=angle)
                  for i, (xy, angle) in enumerate([((-9, 100), 90), ((-5, 20), 270), ((5, 4), 0),
                                                  ((-4, 115), 90), ((-7, 75), 90), ((-7, 80), None)])}
        images["4"]["is_pano"] = True
        terrain = SimpleNamespace(at=lambda x, y: 12 if y < 110 else float("nan"))
        with patch("regional_mapillary.inventory", return_value=(images, True)) as query, \
                patch("regional_mapillary.location", side_effect=lambda item: item["xy"]):
            photos, capped = border_views([0, 0, 256, 256], [], 2, "token", terrain)
        self.assertTrue(capped)
        self.assertEqual(photos, [images["0"]])
        query.assert_called_once_with((-32, -32, 288, 288), "token")

    def test_revisit_keeps_support_and_finds_a_new_bearing(self):
        prior = dict(frames=[frame(1, 105), frame(2, 115), frame(3, 94)],
                     location=dict(landmarks=[dict(support=["1/0", "2/0"], refinement=dict(stable=True))]))
        review = dict(decisions=[dict(kind="signal", decision="surface-mismatch", support=["1/0", "2/0"],
                                      position=[110, 120, 13]),
                                 dict(kind="facade", decision="accepted", fitImage="2", validationImages=["3"])])
        cameras = {str(i): dict(id=str(i), xy=xy, computed_compass_angle=heading)
                   for i, xy, heading in [(1, (105, 100), 0), (2, (115, 100), 0), (3, (94, 100), 0),
                                          (4, (95, 120), 90), (5, (120, 120), 90)]}
        missing = cameras.pop("2")
        with patch("regional_mapillary.location", side_effect=lambda item: item["xy"]), \
                patch("regional_mapillary.fetch", return_value=missing):
            args = cameras, [cameras["5"]], [0, 0, 256, 256], [0, 0, 0]
            photos, stats = revisit(*args, 4, prior, review, "token")
            self.assertEqual([p["id"] for p in photos], ["1", "2", "3", "4"])
            self.assertEqual(stats, dict(retained=3, missing=0, complementary=1))
            with self.assertRaisesRegex(ValueError, "budget"):
                revisit(*args, 2, prior, review, "token")

    def test_panorama_gets_one_inward_crop_and_exact_replay(self):
        item = dict(id="123", is_pano=True, computed_geometry={"coordinates": [0., 0.]})
        with patch("regional_mapillary.inventory", return_value=({"123": item}, False)), \
                patch("regional_mapillary.location", return_value=(-6, 5)):
            selected, _ = alternate_views([0, 0, 256, 256], [(10, 5)], 16, "token", GROUND)
        self.assertEqual(selected, [dict(item, computed_compass_angle=90.)])
        camera = Panorama(item, (0, 0), GROUND, SimpleNamespace(transform=lambda x, y: (x, y)), 1024, 512)
        desired = np.array([[0., -1., 0.], [0., 0., -1.], [1., 0., 0.]])
        pixels = np.zeros((512, 1024, 3), dtype=np.uint8)
        pixels[:, 700:820] = 152
        corrected, valid, fov = rectify(camera, pixels, desired)
        self.assertTrue(valid.all())
        self.assertEqual(corrected[192, 320, 0], 152)
        pose = dict(rotation=desired.tolist(), position=camera.c.tolist(), fov=fov)
        frames = {"123": dict(pose=pose, panoramaRotation=camera.R.tolist(),
                              rectifiedHash=digest(corrected.tobytes()))}
        with patch("regional_mapillary.stream_images", return_value=[(item, pixels)]) as download:
            replay = references(frames, dict(origin=ORIGIN), GROUND, "token", None,
                                lambda rgb: np.zeros(rgb.shape[:2], dtype=int))
        download.assert_called_once_with([dict(id="123", is_pano=True)], "token")
        np.testing.assert_equal(replay["123"][0], corrected)

    def test_calibration_preserves_stable_tracks_and_matching_render(self):
        with tempfile.TemporaryDirectory() as tmp:
            original, trial = Path(tmp)/"base", Path(tmp)/"trial"
            records = [frame(1, 105), frame(2, 115)]
            first = records[0]
            first.update(calibration={"applied": False}, sourcePose=first["pose"], comparison="before")
            original.write_bytes(b"base")
            for x, accepted in [(115, False), (105.01, True)]:
                trial.write_bytes(b"trial")
                candidate = frame(1, x)["pose"]
                poses = guarded_poses(records, {"1": (candidate, "after", trial, original)},
                                      dict(origin=ORIGIN, id="x-24_y-12"), GROUND, geo.Polygon(), geo.Polygon())
                self.assertTrue(poses["landmarks"][0]["refinement"]["stable"])
                self.assertEqual(first["calibration"]["applied"], accepted)
                self.assertFalse(trial.exists())
                self.assertEqual(original.read_bytes(), b"trial" if accepted else b"base")
                self.assertEqual(first["comparison"], "after" if accepted else "before")
                self.assertEqual(first["pose"], candidate if accepted else first["sourcePose"])

    def test_wide_crossing_cannot_paint_over_island(self):
        item = dict(position=[0, 0, 0], kind="crossing")
        road = geo.box(-7, -40, 7, 40)
        walk = geo.box(-9, -40, 9, 40).difference(road)
        self.assertTrue(check(item, [0, 0], road, walk)["compatible"])
        island = geo.box(2, -40, 3, 40)
        self.assertFalse(check(item, [0, 0], road.difference(island), walk.union(island))["compatible"])

    def test_extract_only_reviewed_quad_with_linear_colors(self):
        sector = Sector()
        for name, x in (("held", 2.), ("approved", 4.)):
            sector.quad(name, "plaster", [.5, .5, 1], [x, 0., 0.], [1., 0., 0.], [0., 1., 0.], (0., 0.))
        blob, _, ranges = sector.pack(compact=True)
        part, = extract(blob, ranges, ["approved"])
        self.assertEqual(part["wall"], "approved")
        xyz = np.frombuffer(base64.b64decode(part["position"]), "<f4").reshape(-1, 3)
        np.testing.assert_equal(xyz[:, 0], [4, 5, 5, 4])
        self.assertEqual(base64.b64decode(part["color"]), bytes([55, 55, 255, 255])*4)

    def test_reject_mixed_revisions_and_failed_replay(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            tile = dict(id="x0_y0", origin=[0, 0, 0])
            data = seal(dict(kind="regional-near-patch", inspectionOnly=True, sector=tile["id"],
                             integration="pinned", origin=tile["origin"], walls=[dict(id="w")], additions=[]))
            atomic(root/tile["id"]/"package.json", data)
            for revision, error in [("different", 0), ("pinned", .006)]:
                row = dict(sector=tile["id"], accepted=["w"], package=data["revision"],
                           views=[dict(mae=0, changedFraction=error)])
                with self.assertRaisesRegex(ValueError, "Unverified playback"):
                    export_tile(root, root, row, {"revision": revision}, tile, root)
