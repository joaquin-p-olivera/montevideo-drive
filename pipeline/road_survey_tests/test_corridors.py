"""Corridor cadence, curved seams, evidence gating and offline comparison."""
from collections import Counter
from copy import deepcopy
import gzip
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np
import shapely as geo

from regional_road_corridor_lines import chains, detect, windows
from regional_road_corridor_scan import OFFSETS, measure_axis, save, transverse
from regional_road_corridor_sites import crossing, enrich, stop_bar
from regional_road_corridors import publish, select, validate
from regional_road_paint import Ortho
from regional_road_review import totals
from regional_world import digest, encoded, read
from world_grid import GRID, tile_bounds


def part(points, trace, lane=12, axis="im:1"):
    profiles = ["0"*len(trace)]*len(OFFSETS)
    profiles[lane] = trace
    return dict(axis=axis, pts=points, profiles=profiles)


def record(sid, *parts):
    return dict(id=sid, parts=list(parts), image="fixture", probes=[])


def find(records):
    stats = Counter()
    return [item for c in chains(records) for _, item in detect(c, stats)]


def paths(y):
    return [[[0, y], [5, y]]]


def base():
    return {"x0_y0": dict(paint=[], zebras=[], controlReviews=[])}


class CorridorTests(unittest.TestCase):
    def test_reversed_seam_joins_pulses_without_drawing_through_gaps(self):
        trace = ("1"*9+"0"*15)*10
        a = part([[0, 0], [30, 0]], trace[:120], 15)
        b = part([[60, 0], [30, 0]], trace[120:][::-1], 9)
        records = {"x0_y0": record("x0_y0", a), "x1_y0": record("x1_y0", b)}
        item, = find(records)
        self.assertEqual(item["kind"], "dashed")
        self.assertEqual(item["pulseCount"], 10)
        self.assertEqual(item["periodM"], 6)
        self.assertEqual(len(item["parts"]), 2)
        self.assertEqual(find(dict(reversed(list(records.items())))), [item])
        for path in item["pathsXY"]:
            self.assertEqual(len(path), 9)
            self.assertTrue(all(y == 1.5 for _, y in path))
        b["axis"] = "im:2"
        self.assertFalse(find(records))

    def test_do_not_follow_forks_or_turns(self):
        a = part([[0, 0], [30, 0]], "1"*120)
        b = part([[30, 0], [30, 30]], "1"*120)
        records = {"x0_y0": record("x0_y0", a), "x1_y0": record("x1_y0", b)}
        self.assertFalse(find(records))
        records["x2_y0"] = record("x2_y0", part([[30, 0], [60, 0]], "1"*120))
        self.assertFalse(find(records))

    def test_bends_follow_measured_centerline(self):
        points = [[0, 0], [30, 1], [60, 0]]
        item, = find({"x": record("x", part(points, "1"*240))})
        self.assertEqual(item["kind"], "solid")
        self.assertGreater(item["pathsXY"][0][120][1], .98)
        self.assertLess(item["pathsXY"][0][0][1], .01)

    def test_overlapping_windows_keep_supported_tails(self):
        self.assertEqual(windows(199), [])
        self.assertEqual(windows(200), [(0, 200)])
        self.assertEqual(windows(384), [(0, 384)])
        for trace, pulses in [("1"*720, 1), (("1"*8+"0"*16)*30, 30)]:
            item, = find({"x": record("x", part([[0, 0], [180, 0]], trace))})
            self.assertEqual(item["pulseCount"], pulses)
            self.assertGreater(item["spanM"], 170)

    def test_missing_data_is_not_a_dash_gap(self):
        trace = ("1"*9+"."*15)*10
        self.assertFalse(find({"x": record("x", part([[0, 0], [60, 0]], trace))}))
        with self.assertRaisesRegex(ValueError, "profile"):
            find({"x": record("x", part([[0, 0], [60, 0]], trace[:-1]))})

    def test_real_scan_spacing_and_missing_coverage(self):
        rgb = np.full((80, 256, 3), 78, np.uint8)
        for col in range(8, 248, 24):
            rgb[40, col:col+10] = 225
        image = Ortho((0, 0, 64, 20), rgb, "example")
        axis = dict(axis="im:1", pts=[[2, 10], [62, 10]])
        road = geo.box(0, 0, 64, 20)
        measured = measure_axis(image, road, axis)
        item, = find({"x": record("x", measured)})
        self.assertEqual(item["pulseCount"], 10)
        image.valid = np.zeros(rgb.shape[:2], bool)
        self.assertFalse(find({"x": record("x", measure_axis(image, road, axis))}))

    def test_review_short_repetition_and_avoid_duplicate_baseline(self):
        raw = dict(kind="dashed", pulseCount=3, pathsXY=paths(0), color="white", confidence="moderate")
        proposals = [("x0_y0", raw), ("x0_y0", dict(raw, pulseCount=5, pathsXY=paths(1))),
                     ("x0_y0", dict(raw, pulseCount=5, pathsXY=paths(2), color="yellow"))]
        b = base()
        b["x0_y0"]["paint"].append(dict(status="candidate", id="baseline", pathsXY=paths(1)))
        rows = select(b, proposals)["x0_y0"]
        self.assertCountEqual([r["status"] for r in rows], ["review-overlap", "review-cadence", "review-cadence"])
        self.assertTrue(all("pathsXY" not in r for r in rows))


class SiteTests(unittest.TestCase):
    def test_pair_requires_repeated_boundaries_and_unique_solution(self):
        def line(offset):
            return dict(offsetM=offset, span=[5, 45], pathsXY=paths(offset))
        frame = dict(lines=[line(-2), line(2)], stripes=[])
        frames = [deepcopy(frame) for _ in range(3)]
        self.assertEqual(crossing(frames)["separationM"], 4)
        frames[1]["lines"].append(line(2.5))
        self.assertIsNone(crossing(frames))
        frames[1] = frame
        for i in (0, 2):
            frames[i]["lines"].pop()
        self.assertIsNone(crossing(frames))

    def test_stop_bar_requires_three_headings(self):
        line = dict(offsetM=0, span=[5, 25], pathsXY=paths(0))
        frame = dict(lines=[line], stripes=[])
        self.assertEqual(stop_bar([frame]*3)["headingVotes"], 3)
        self.assertIsNone(stop_bar([frame, frame, dict(lines=[], stripes=[])]))

    def test_zebra_extensions_retain_cores_and_stop_on_dark_pixels(self):
        rgb = np.full((80, 80, 3), 80, np.uint8)
        for col in range(24, 56, 4):
            rgb[32:48, col:col+2] = 240
        frames = transverse(Ortho((0, 0, 20, 20), rgb, "fixture"), geo.box(0, 0, 20, 20),
                            [10, 10], [1, 0])
        row = crossing(frames)
        self.assertEqual(row["kind"], "zebra")
        row.update(worldXY=[10, 10], source=["controls", 1], confidence="strong")
        b = base()
        b["x0_y0"]["zebras"].append(dict(status="candidate", source=row["source"], probeIndex=0,
                                        worldXY=row["worldXY"], pathsXY=frames[1]["stripes"]))
        candidate, = select(b, [("x0_y0", row)])["x0_y0"]
        self.assertEqual(candidate["replaces"], "x0_y0/zebra/0")
        self.assertGreater(candidate["extensionM"], 0)
        self.assertTrue(all(geo.LineString(p).length <= 3.75 for p in candidate["pathsXY"]))

    def test_reference_site_never_overrides_stop_yield_conflict(self):
        b = base()
        option = dict(osmId=5, worldXY=[2, 0])
        review = dict(featureId="1", candidates=[option], worldXY=[3, 0],
                      kind="stop", decision="stop-yield-conflict")
        b["x0_y0"]["controlReviews"].append(review)
        records = {"x0_y0": record("x0_y0", part([[0, 0], [10, 0]], "0"*40))}
        ref = dict(signals=[dict(name="junction", osm_nodes=[5], mapillary_features=["1"])])
        enrich(list(records.values()), records, b, {"x0_y0": []}, ref)
        self.assertEqual(review["evidence"], "conflict")
        self.assertEqual(option["commonAxes"], ["im:1"])
        self.assertNotIn("preferredOsmId", review)
        review.update(kind="traffic_signals", decision="unresolved")
        enrich(list(records.values()), records, b, {"x0_y0": []}, ref)
        self.assertEqual(review["evidence"], "reviewed-site")


class ReplayTests(unittest.TestCase):
    def test_revision_bound_replay_and_inline_acquisition(self):
        sid = "x0_y0"
        tile = dict(id=sid, origin=tile_bounds(0, 0)[:2], paint=[], controls=[], probes=[], signs=[], image="fixture")
        pack = dict(kind="regional-road-review", schemaVersion=1, crs=GRID["crs"], inspectionOnly=True,
                    tiles=[tile], totals=totals([tile]), attribution=["example"])
        pack["revision"] = digest(encoded(pack))
        scan = record(sid, part([[0, 0], [60, 0]], ("1"*9+"0"*15)*10))
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            raw, samples = folder/"review.gz", folder/"scan.gz"
            raw.write_bytes(gzip.compress(encoded(pack)))
            save(pack, {sid: scan}, samples)
            with self.assertRaises(FileExistsError):
                save(pack, {sid: scan}, samples)
            first = publish(raw, folder/"a", samples)
            self.assertEqual(first, publish(raw, folder/"b", samples))
            self.assertEqual(first["comparison"]["dashed"], dict(baseline=0, additional=1, combined=1))
            self.assertTrue(read(folder/"a"/"x0_y0.json")["inspectionOnly"])
            with self.assertRaisesRegex(ValueError, "fresh"):
                publish(raw, folder/"a", samples)
            changed = json.loads(gzip.decompress(samples.read_bytes()))
            changed["tiles"][sid]["image"] = "other"
            with self.assertRaisesRegex(ValueError, "Mismatched"):
                validate(pack, changed)
            self.assertEqual(publish(raw, folder/"legacy")["totals"]["scanned"], 0)
            tile["corridor"] = scan
            del pack["revision"]
            pack["revision"] = digest(encoded(pack))
            raw.write_bytes(gzip.compress(encoded(pack)))
            self.assertEqual(first["tiles"], publish(raw, folder/"inline")["tiles"])
