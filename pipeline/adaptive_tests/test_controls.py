"""Offline tests for bounded, one-camera-at-a-time substitution audits."""
from copy import deepcopy
import csv
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np

import regional_adaptive as job
import regional_adaptive_controls as controls
from test_recovery import limited, sample


class Controls(unittest.TestCase):
    def test_limits(self):
        for limit in (-1, True, 49, 1.2):
            with self.subTest(limit=limit), self.assertRaisesRegex(ValueError, "control budget"):
                job.queue(None, None, None, None, 24, 96, 12, limit)

    def test_skipped_transfers_and_cap_are_not_losses(self):
        screen = SimpleNamespace(context=(None, None, None),
                                 images={str(i): {"id": str(i)} for i in range(4)},
                                 swaps={str(4+i): (str(i), {1}) for i in range(4)})
        analyzed = {"4", "5", "6"}
        calls = []

        def stream(items, token):
            calls.append([i["id"] for i in items])
            yield "network"
            yield items[1], None

        with patch.object(job.survey, "stream_images", side_effect=stream):
            def run():
                return controls.acquire(screen, {1:"a"}, {}, analyzed, 2, "test",
                                        lambda *_: SimpleNamespace(c=[np.nan]*3))
            pairs = run()
            screen.swaps = dict(reversed(screen.swaps.items()))
            self.assertEqual(pairs, run())
        self.assertEqual(calls[0], calls[1])
        self.assertEqual(len(calls[0]), 2)
        self.assertNotIn("3", calls[0])
        frames = dict.fromkeys(analyzed)
        stats = dict(replaced=4, analyzedIds=sorted(frames))
        part = dict(walls=[], controls=pairs, report=dict(diagnostics=dict(preflight=stats)),
                    comparison=dict(frames=frames, walls={"a":dict(group="missing")}))
        controls.validate(part, {"controlLimit":2}, set())
        with TemporaryDirectory() as tmp:
            summary = controls.publish(Path(tmp), {"s":part}, "rev")
            with (Path(tmp)/"controls.csv").open() as stream:
                rows = list(csv.DictReader(stream))
        self.assertEqual(summary["attempted"], 2)
        self.assertEqual(summary["pairs"], dict(originalUnavailable=1, unknownGround=1,
                                               overBudget=1, replacementUnavailable=1, compared=0))
        self.assertEqual(sum(summary["missing"].values()), 0)
        self.assertEqual(len(rows), 4)
        self.assertTrue(all(not r["acceptance"] and not r["support"] for r in rows))
        for limit in (0, 1, 3):
            with self.subTest(limit=limit), self.assertRaises(ValueError):
                controls.validate(part, {"controlLimit":limit}, set())

    def audit(self):
        # Three calibrated votes confirm the old color only with the original.
        wall = limited()
        wid = wall["wallId"]
        screen = SimpleNamespace(context=(None, None, None), images={"3": {"id":"3"}},
                                 swaps={"6": ("3", {1})})
        observations = {1:[sample(5), sample(4)]}
        meta = sample(3)
        meta.update(computed_rotation=[0,0,1], thumb_1024_url="private")
        sites = dict(projected=40, retained=40)

        def measure(cam, image, scene, blockers, stats, counts):
            stats.update(neutralFallback=1)
            counts[1] = sites
            return [(k, np.ones(3), 1., 40, .01) for k in (1, 2)]

        with patch.object(job.survey, "stream_images", return_value=[(meta, None)]), \
                patch.object(controls.light, "measure", side_effect=measure):
            pairs = controls.acquire(screen, {1:wid, 2:"extra"}, observations, {"4","5","6"}, 1,
                                     "token", lambda *_: SimpleNamespace(c=meta["xy"]))
        self.assertEqual(len(observations[1]), 2)
        self.assertNotIn(b"private", job.encoded(pairs))
        self.assertEqual(pairs[0]["targets"], [wid])
        frames = dict.fromkeys("456", pairs[0]["frame"])
        views = dict.fromkeys("45", dict(adaptive=40, sites=sites, legacy=0))
        row = dict(group="checks", adaptive="insufficientSamples", views=views)
        stats = dict(replaced=1, analyzedIds=["6"])
        return dict(walls=[wall], controls=pairs, report=dict(diagnostics=dict(preflight=stats)),
                    comparison=dict(frames=frames, walls={wid:row}))

    def test_original_can_win_a_corroboration_and_replay_offline(self):
        part = self.audit()
        controls.validate(part, {"controlLimit":1}, {"1", "2"})
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            summary = controls.publish(folder, {"s":part}, "rev")
            self.assertEqual(summary["checks"]["originalOnly"], 1)
            self.assertEqual(summary["photos"]["originalOnly"], 1)
            self.assertEqual(summary["support"]["originalOnly"], 1)
            expected = {p:p.read_bytes() for p in folder.iterdir()}
            controls.publish(folder, {"s":deepcopy(part)}, "rev")
            for path, data in expected.items():
                self.assertEqual(path.read_bytes(), data)

    def test_reject_invalid_receipts(self):
        original = self.audit()
        for change in ("history", "identity", "target", "unexpected", "sample", "vote", "frame", "replay", "duplicate"):
            part = deepcopy(original)
            pair = part["controls"][0]
            wall = pair["walls"][pair["targets"][0]]
            excluded = set()
            if change == "history":
                excluded.add("3")
            elif change == "identity":
                pair["original"] = "4"
            elif change == "target":
                pair["targets"].append("foreign")
            elif change == "unexpected":
                pair["url"] = "private"
            elif change == "sample":
                wall["samples"] -= 1
            elif change == "vote":
                wall["votes"][0]["id"] = "5"
            elif change == "replay":
                part["comparison"]["walls"][pair["targets"][0]]["adaptive"] = "confirmed"
            elif change == "frame":
                pair["frame"]["balance"] = "poorReference"
            else:
                part["controls"].append(pair)
            with self.subTest(change=change), self.assertRaises(ValueError):
                controls.validate(part, {"controlLimit":1}, excluded)
