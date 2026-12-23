"""Street camera controls without network, credentials or stored photographs."""
import unittest
from unittest.mock import patch

import numpy as np

from regional_road_photo_match import decide, match, samples, score
from regional_road_photos import collect, plan


def frame(key, x, y, heading=0., sequence="a"):
    return dict(id=key, xy=(x, y), computed_compass_angle=heading, is_pano=False,
                captured_at=1, sequence=sequence)


def evidence(key, x, sequence, offset=0.):
    return dict(status="response", photo=key, xy=[x, 0], sequence=sequence, offsetM=offset)


class ParallelCamera:
    c = np.zeros(3)

    def project(self, pts):
        return pts[:, :2]*10+[100, 0], np.ones(len(pts), dtype=bool)


class RoadPhotos(unittest.TestCase):
    def setUp(self):
        self.row = dict(kind="solid", color="white", sector="x0_y0", pathsXY=[[[0, 9], [0, 17]]])

    def test_opposite_heading_and_separated_sequences(self):
        images = {item["id"]: item for item in (frame("1", 0, 1), frame("2", 0, 1.5),
                  frame("3", 0, -4, sequence="b"), frame("4", 0, 0, 180))}
        jobs = plan({"line": self.row}, images, 3)
        self.assertEqual([item["id"] for item, _ in jobs], ["1", "3"])
        self.assertEqual(len(plan({"line": self.row}, images, 1)), 1)

    def test_projection_and_offset_sign(self):
        rgb = np.full((220, 200, 3), 65, np.uint8)
        trace = samples(self.row)
        self.assertEqual(match(self.row, ParallelCamera(), rgb, trace)["status"], "low-contrast")
        rgb[:, 89:92] = 200
        view = match(self.row, ParallelCamera(), rgb, trace)
        self.assertEqual((view["status"], view["offsetM"]), ("response", 1.))
        rgb[:, 109:112] = 200
        self.assertEqual(match(self.row, ParallelCamera(), rgb, trace)["status"], "ambiguous-peak")

    def test_dashed_needs_distinct_strokes_and_dark_gaps(self):
        groups = np.array([0, 0, 0, 1, 1, 1, 2, 2, 2, -1, -1])
        ok = np.ones(len(groups), bool)
        row = dict(kind="dashed")
        self.assertIsNone(score(row, groups, ok, ok))
        self.assertIsNone(score(row, groups, ok, (groups >= 0) & (groups < 2)))
        self.assertEqual(score(row, groups, ok, groups >= 0)["hits"], 9)

    def test_pair_needs_both_sides(self):
        groups = np.repeat([0, 1], 10)
        ok = np.ones(len(groups), bool)
        row = dict(kind="paired", boundarySplit=1)
        self.assertIsNone(score(row, groups, ok, groups == 1))
        self.assertIsNotNone(score(row, groups, ok, ok))

    def test_require_distinct_sequences_positions_and_consensus(self):
        first = evidence("1", 0., "a")
        self.assertEqual(decide([])["decision"], "unobserved")
        for other in (evidence("2", 6., "a"), evidence("2", 2., "b"), evidence("1", 6., "b")):
            self.assertEqual(decide([first, other])["decision"], "single-source")
        second = evidence("2", 6., "b", .25)
        self.assertEqual(decide([first, second])["decision"], "corroborated")
        self.assertEqual(decide([first, second, evidence("3", 8., "c", 1)])["decision"], "conflicting-views")
        pair = [evidence("1", 0., "a", -1), evidence("2", 6., "b", -1)]
        self.assertEqual(decide(pair), dict(decision="offset-review", suggestedOffsetM=-1.))

    def test_inventory_failure_is_not_evidence(self):
        with patch("regional_road_photos.inventory", side_effect=RuntimeError("bad request")):
            with self.assertRaisesRegex(ValueError, "inventory"):
                collect({"line": self.row}, "fixture", 1)

class PhotoReviewTests(unittest.TestCase):
    def fixture(self, shift=0.):
        from regional_road_photos import publish
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from regional_world import read
        row = dict(id="path", sector="x0_y0", kind="solid", pathsXY=[[[0, 0], [0, 10]]])
        rows = {"path": row}
        views = [dict(evidence(str(i), 6*i, str(i), shift), capturedAt=1, panoramic=False,
                      hits=10, samples=16, fraction=.625, heightM=1.45) for i in range(2)]
        with TemporaryDirectory() as folder:
            out = Path(folder)/"report.json"
            publish(rows, {"corridors": "fixture"}, {"analyzed": 2}, {"path": views}, out)
            return rows, read(out)

    def test_pinned_report_and_independent_proposals(self):
        from regional_road_photo_review import verify, handoff
        for shift in (0., 1.):
            rows, report = self.fixture(shift)
            verify(report, rows, report["source"])
            result = handoff(rows, report)
            self.assertTrue(result["inspectionOnly"])
            if not shift:
                self.assertFalse(result["correctionsForReview"])
                self.assertEqual(result["corroborated"][0]["pathsXY"], rows["path"]["pathsXY"])
            else:
                self.assertFalse(result["corroborated"])
                item, = result["correctionsForReview"]
                self.assertEqual(item["proposedPathsXY"], [[[-1, 0], [-1, 10]]])
                self.assertEqual(rows["path"]["pathsXY"][0][0], [0, 0])

    def test_mismatched_and_modified_reports(self):
        from regional_road_photo_review import verify
        from regional_world import digest, encoded
        rows, report = self.fixture()
        with self.assertRaisesRegex(ValueError, "Mismatched"):
            verify(report, rows, {"corridors": "other"})
        for field, value, message in (("decision", "single-source", "drift"), ("url", "private", "observation"),
                                      ("photo", "1", "Duplicate"), ("fraction", .9, "measurements")):
            rows, report = self.fixture()
            target = report["targets"][0]
            if field == "decision":
                target[field] = value
            else:
                target["views"][0][field] = value
            del report["revision"]
            report["revision"] = digest(encoded(report))
            with self.assertRaisesRegex(ValueError, message):
                verify(report, rows, report["source"])

    def test_follow_up_excludes_seen_frames_and_requires_an_independent_position(self):
        row = dict(kind="solid", pathsXY=[[[0, 9], [0, 17]]])
        prior = {"path": [evidence("1", 0, "a")], "other": [evidence("2", 5, "b")]}
        images = {f["id"]: f for f in (frame("1", 0, 0), frame("2", 0, 5, sequence="b"),
                  frame("3", 0, -5), frame("4", 0, -2, sequence="b"), frame("5", 0, -6, sequence="c"))}
        jobs = plan({"path": row}, images, 10, prior)
        self.assertEqual([(f["id"], keys) for f, keys in jobs], [("5", ["path"])])

    def test_follow_up_keeps_prior_evidence_and_unrelated_targets(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from regional_road_photo_review import follow_up, verify
        from regional_road_photos import publish
        from regional_world import read
        rows, report = self.fixture()
        first, second = report["targets"][0]["views"]
        rows["other"] = dict(rows["path"], id="other")
        with TemporaryDirectory() as folder:
            base, out = Path(folder)/"base.json", Path(folder)/"out.json"
            publish(rows, report["source"], {"analyzed": 1}, {"path": [first]}, base)
            original = read(base)
            with patch("regional_road_photo_review.collect",
                       return_value=({"analyzed": 1}, {"path": [second]})) as collect_new:
                follow_up(rows, original, "fixture", 1, out)
            self.assertEqual(set(collect_new.call_args.args[0]), {"path"})
            merged = read(out)
            verify(merged, rows, report["source"])
            self.assertEqual(original, read(base))
            self.assertEqual(merged["metrics"]["priorRevision"], original["revision"])
            self.assertEqual(merged["totals"], {"unobserved": 1, "corroborated": 1})
