"""Projection, contrast and paired replay checks without camera access."""
import unittest
from unittest.mock import patch

import numpy as np

from regional_road_photo_benchmark import collect, compare
from regional_road_photo_match import HEIGHTS, MODEL, grid_camera, match, samples
from regional_world import digest, encoded


class Pinhole:
    c = np.zeros(3)
    R = np.eye(3)

    def project(self, pts):
        x, y, z = pts.T
        return np.column_stack([320+460*x/y, 180-460*z/y]), y > 0


def street(height, offset, brightness=84):
    """Rasterize 14 cm dashes from ray intersections with a flat road."""
    v, u = np.indices((360, 640))
    y = 460*height/np.maximum(v-180, 1)
    x = y*(u-320)/460
    rgb = np.full((360, 640, 3), 64, np.uint8)
    mask = (abs(x+offset) < .07) & (y >= 7) & (y <= 21) & ((y-7) % 4 < 1.8)
    rgb[mask] = brightness
    return rgb


class Calibration(unittest.TestCase):
    def setUp(self):
        self.row = dict(kind="dashed", pathsXY=[[[0, y], [0, y+1.8]] for y in (7, 11, 15, 19)])
        self.trace = samples(self.row)

    def test_shadowed_dashes_at_known_heights_and_offsets(self):
        for height in HEIGHTS[False]:
            for offset in (-1.125, 0., .375):
                with self.subTest(height=height, offset=offset):
                    image = street(height, offset)
                    args = self.row, Pinhole(), image, self.trace
                    self.assertEqual(match(*args)["status"], "low-contrast")
                    view = match(*args, fine=True)
                    self.assertEqual((view["heightM"], view["offsetM"]), (height, offset))

    def test_noise_floor_opposing_peaks_and_lateral_control(self):
        for image in (street(1.65, 0, 75), street(1.65, 5.5)):
            self.assertEqual(match(self.row, Pinhole(), image, self.trace, fine=True)["status"], "low-contrast")
        image = np.maximum(street(1.65, 1.), street(1.65, -1.))
        self.assertEqual(match(self.row, Pinhole(), image, self.trace, fine=True)["status"], "ambiguous-peak")

    def test_north_in_grid_coordinates_and_no_rotation_leak(self):
        class TiltedGrid:
            def transform(self, lon, lat):
                return lon+3*lat, 4*lat

        base = Pinhole()
        adjusted = grid_camera(base, TiltedGrid(), 0., 0.)
        np.testing.assert_allclose(adjusted.R @ [.6, .8, 0], [0, 1, 0], atol=1e-10)
        np.testing.assert_allclose(adjusted.R @ [.8, -.6, 0], [1, 0, 0], atol=1e-10)
        np.testing.assert_array_equal(base.R, np.eye(3))


class PairedReplay(unittest.TestCase):
    def setUp(self):
        self.rows = {"path": dict(kind="solid", pathsXY=[[[0, 9], [0, 17]]])}
        cameras = [dict(photo=str(i), xy=[0, i*6], panoramic=False, sequence=str(i),
                        capturedAt=10, status="low-contrast") for i in (1, 2)]
        self.report = dict(revision="base", targets=[dict(id="path", kind="solid", views=cameras, decision="inconclusive")])
        response = dict(status="response", offsetM=.375, heightM=1.65, fraction=.75, hits=12, samples=16)
        self.result = {"path": dict(legacy=dict(status="low-contrast"), calibrated=response,
                                    translated=dict(status="not-visible"))}

    def test_pair_uses_one_download_per_camera_and_no_substitution(self):
        with patch("regional_road_photo_benchmark.measure", side_effect=[self.result, None]) as measure:
            benchmark = collect(self.report, self.rows, "fixture", 2)
            self.assertEqual(measure.call_count, 2)
        metrics, views = compare(self.report, benchmark)
        self.assertEqual((metrics["unavailable"], metrics["analyzed"]), (1, 1))
        self.assertEqual(metrics["decisions"]["calibrated"], {"single-source": 1})
        self.assertEqual([v["photo"] for v in views["path"]], ["1"])

    def test_budget_precedes_requests(self):
        with patch("regional_road_photo_benchmark.measure") as measure:
            with self.assertRaisesRegex(ValueError, "budget"):
                collect(self.report, self.rows, "fixture", 1)
            measure.assert_not_called()

    def test_same_assignments_and_distinct_measurement_models(self):
        benchmark = dict(model=MODEL, baseline="base", data={"1": self.result, "2": self.result})
        benchmark["revision"] = digest(encoded(benchmark))
        metrics, _ = compare(self.report, benchmark)
        self.assertEqual(metrics["transitions"], {"inconclusive to corroborated": 1})
        self.assertEqual(metrics["decisions"]["translated"], {"inconclusive": 1})
        for bad, message in (({}, "assignments"), ({"path": {}}, "paired measurement"),
                             ({"path": dict(self.result["path"], legacy=self.result["path"]["calibrated"])},
                              "measurements"),
                             ({"path": dict(self.result["path"], translated=dict(photo="9"))}, "override")):
            benchmark["data"]["1"] = bad
            del benchmark["revision"]
            benchmark["revision"] = digest(encoded(benchmark))
            with self.assertRaisesRegex(ValueError, message):
                compare(self.report, benchmark)

    def test_replay_rejects_too_few_hits_even_with_a_valid_ratio(self):
        self.result["path"]["calibrated"].update(hits=3, samples=4)
        benchmark = dict(model=MODEL, baseline="base", data={"1": self.result, "2": self.result})
        benchmark["revision"] = digest(encoded(benchmark))
        with self.assertRaisesRegex(ValueError, "measurements"):
            compare(self.report, benchmark)

    def test_additional_views_require_independent_cameras_and_the_exact_parent(self):
        from regional_road_photo_benchmark import extend
        benchmark = dict(model=MODEL, baseline="base", data={"1": self.result, "2": None})
        benchmark["revision"] = digest(encoded(benchmark))
        metrics, views = compare(self.report, benchmark)
        args = self.report, self.rows, benchmark, metrics, views
        camera = dict(photo="3", xy=[0, 14], panoramic=False, sequence="3", capturedAt=10)
        item = dict(camera=camera, measurements=self.result["path"])

        def extra(observation, parent=benchmark["revision"]):
            data = dict(parent=parent, metrics={"analyzed": 1}, observations={"path": [observation]})
            return dict(data, revision=digest(encoded(data)))

        merged, observations, _ = extend(*args, extra(item))
        self.assertEqual(merged["decisions"]["calibrated"], {"corroborated": 1})
        self.assertEqual(merged["firstPass"]["decisions"]["calibrated"], {"single-source": 1})
        self.assertEqual([v["photo"] for v in observations["path"]], ["1", "3"])
        with self.assertRaisesRegex(ValueError, "Mismatched"):
            extend(*args, extra(item, "other"))
        for change in (dict(sequence="1"), dict(xy=[0, 7]), dict(photo="1"), dict(photo="2")):
            with self.assertRaises(ValueError):
                extend(*args, extra(dict(item, camera=dict(camera, **change))))

    def test_disagreement_and_translated_hits_are_withheld_from_pe(self):
        from regional_road_photo_review import handoff
        calibrated = self.result["path"]["calibrated"]
        self.result["path"]["legacy"] = dict(calibrated, heightM=1.45, offsetM=-1.)
        self.result["path"]["translated"] = calibrated
        benchmark = dict(model=MODEL, baseline="base", data={"1": self.result, "2": self.result})
        benchmark["revision"] = digest(encoded(benchmark))
        metrics, views = compare(self.report, benchmark)
        self.assertEqual(metrics["decisions"]["calibrated"], {"corroborated": 1})
        self.assertEqual(metrics["reviewHolds"]["path"], ["translated-control", "detector-disagreement"])
        report = dict(self.report, source={}, metrics=metrics,
                      targets=[dict(id="path", decision="corroborated", views=views["path"])])
        result = handoff(self.rows, report)
        self.assertFalse(result["corroborated"])
        self.assertFalse(result["correctionsForReview"])
