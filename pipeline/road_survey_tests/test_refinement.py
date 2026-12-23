"""Contract tests for profile recovery, geometry, seam handling and control diagnostics."""
from copy import deepcopy
import gzip
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np
import shapely as geo

from regional_road_controls import inspect_controls
from regional_road_geometry import paths, pattern, zebra_groups
from regional_road_paint import Ortho, longitudinal
from regional_road_refinement import publish, refine
from regional_road_review import correlate, flag_overlaps, review_tile, totals
from regional_road_samples import Recovery, attach
from regional_road_survey import observe, survey
from regional_world import digest, encoded, read
from world_grid import GRID, tile_bounds


def line(y=0, profile="1"*25, color="white", source=None):
    return dict(source=source or ["axis", 0], color=color, profile=profile,
                supportM=profile.count("1")*.25, pathXY=[[0, y], [(len(profile)-1)*.25, y]])


def tile(number=0, paint=(), probes=(), controls=(), signs=()):
    return dict(id=f"x{number}_y0", origin=tile_bounds(number, 0)[:2], image="fixture",
                paint=list(paint), probes=list(probes), controls=list(controls), signs=list(signs))


class GeometryTests(unittest.TestCase):
    def test_measured_dashes_preserve_holes_and_reversed_orientation(self):
        profile = "11111111"+"0000"+"11111111"+"0000"+"11111111"
        self.assertEqual(pattern(profile), "dashed")
        self.assertEqual(pattern("1111111100011111111"), "irregular")
        self.assertEqual(pattern("11111111011111111"), "solid")
        row = line(profile=profile)
        result = paths(row)
        self.assertEqual(result, [[[0, 0], [1.75, 0]], [[3, 0], [4.75, 0]], [[6, 0], [7.75, 0]]])
        row["pathXY"].reverse()
        self.assertEqual(paths(row), [p[::-1] for p in result[::-1]])

    def test_measurement_survives_survey_to_review(self):
        rgb = np.full((80, 80, 3), 80, np.uint8)
        for start in (16, 32, 48):
            rgb[40, start:start+12] = 245
        axis = geo.LineString([(4, 10), (16, 10)])
        lines = longitudinal(Ortho((0, 0, 20, 20), rgb, "fixture"), geo.box(0, 0, 20, 20), axis)
        source = dict(id="x0_y0", axes=[dict(axis="test", part=0, longitudinalCandidates=lines)],
                      image="fixture", controls=[], crossings=[], reviewedZebras=[])
        raw = review_tile(source, [])
        flag_overlaps([raw])
        item, = next(refine([raw]))["paint"]
        self.assertEqual((item["status"], item["kind"], len(item["pathsXY"])), ("candidate", "dashed", 3))

    def test_legacy_profiles_and_invalid_support(self):
        row = line()
        row.pop("profile")
        raw = tile(paint=[row])
        flag_overlaps([raw])
        item, = next(refine([raw]))["paint"]
        self.assertEqual(item["status"], "missing-profile")
        self.assertNotIn("pathsXY", item)
        for profile in ("1", "1"*24+"2", "1"*23+"01"):
            with self.assertRaisesRegex(ValueError, "profile"):
                paths(dict(row, profile=profile))

    def test_overlap_at_seam_selects_one_observed_path_independent_of_order(self):
        a, b = line(), line(.1)
        b["pathXY"].reverse()
        tiles = [tile(paint=[a]), tile(1, [b])]
        flag_overlaps(tiles)
        first = list(refine(tiles))
        self.assertEqual(first, list(refine(tiles[::-1])))
        rows = [t["paint"][0] for t in first]
        selected, = [r for r in rows if r["status"] == "candidate"]
        suppressed, = [r for r in rows if r["status"] == "duplicate"]
        self.assertEqual(selected["id"], suppressed["representedBy"])
        self.assertNotIn("pathsXY", suppressed)
        self.assertIn(selected["pathsXY"][0], (a["pathXY"], b["pathXY"]))
        b.pop("reviewWith")
        with self.assertRaisesRegex(ValueError, "overlap"):
            list(refine(tiles))

    def test_colours_parallel_lines_and_transitive_chains_are_held(self):
        for rows in ([line(), line(.1, color="yellow")], [line(), line(.25)],
                     [line(), line(.18), line(.36)]):
            raw = tile(paint=rows)
            flag_overlaps([raw])
            for item in next(refine([raw]))["paint"]:
                self.assertEqual(item["status"], "overlap-review")
                self.assertNotIn("pathsXY", item)

    def test_paired_crossing_needs_both_edges(self):
        source = ["crossings", "edge"]
        probe = dict(source=source, headingVotes=2, result="paired-lines-candidate")
        raw = tile(paint=[line(y, source=source) for y in (0, 3, 9)], probes=[probe])
        flag_overlaps([raw])
        self.assertEqual([r["status"] for r in next(refine([raw]))["paint"]],
                         ["candidate", "candidate", "uncertain-pair"])
        raw["paint"][1].pop("profile")
        self.assertFalse(any("pathsXY" in r for r in next(refine([raw]))["paint"]))

    def test_stop_line_requires_stable_probe_and_dense_support(self):
        source = ["controls", 77]
        probe = dict(source=source, headingVotes=2, result="stop-line-candidate", controlFeature="123")
        raw = tile(paint=[line(source=source), line(3, "111110000011111", source=source)], probes=[probe])
        flag_overlaps([raw])
        a, b = next(refine([raw]))["paint"]
        self.assertEqual((a["kind"], a["controlFeature"]), ("stop-line", "123"))
        self.assertEqual(b["status"], "fragmented")
        probe["headingVotes"] = 1
        with self.assertRaisesRegex(ValueError, "stable"):
            list(refine([raw]))

    def test_competing_stop_lines_are_held_together(self):
        source = ["controls", 12]
        probe = dict(source=source, headingVotes=3, result="stop-line-candidate")
        raw = tile(paint=[line(y, source=source) for y in (0, 2)], probes=[probe])
        flag_overlaps([raw])
        candidates = next(refine([raw]))["paint"]
        self.assertTrue(all(item["status"] == "multiple-stop-lines" for item in candidates))
        self.assertFalse(any("pathsXY" in item for item in candidates))

    def test_zebra_cores_are_measured_and_repeated_probes_do_not_double_paint(self):
        rgb = np.full((80, 80, 3), 90, np.uint8)
        for col in range(24, 56, 4):
            rgb[32:48, col:col+2] = 240
        probe = observe(Ortho((0, 0, 20, 20), rgb, "fixture"), geo.box(2, 0, 18, 20),
                        [10, 10], [1, 0], 7, "crossing")
        paths_xy = probe["stripePathsXY"]
        self.assertEqual(len(paths_xy), 8)
        for a, b in paths_xy:
            self.assertEqual(a[0], b[0])
            self.assertTrue(1 <= math.dist(a, b) <= 2)
        site = dict(probe, worldXY=[10, 10], source=["controls", 1])
        other = dict(site, source=["crossings", "network"])
        tiles = [tile(probes=[site]), tile(1, probes=[other])]
        self.assertCountEqual([r["status"] for r in zebra_groups(tiles).values()], ["candidate", "duplicate"])
        other.pop("stripePathsXY")
        self.assertFalse(any("pathsXY" in r for r in zebra_groups(tiles).values()))


class ControlTests(unittest.TestCase):
    def inspect(self, xs, kinds=None, sites=(0,)):
        nodes = [dict(osmId=i, kind="stop", worldXY=[x, 0], date="2021-06-01") for i, x in enumerate(sites)]
        features = [dict(id=str(i), kind=kinds[i] if kinds else "stop", worldXY=[x, 0],
                         lastSeen=1754307321916) for i, x in enumerate(xs)]
        correlate(features, nodes)
        before = deepcopy(features)
        result = inspect_controls([tile(controls=nodes), tile(1, signs=features)])
        self.assertEqual(before, features)
        return result

    def test_same_site_and_ambiguous_alternatives(self):
        self.assertEqual({d["decision"] for d in self.inspect([2, 3]).values()}, {"shared-site"})
        self.assertEqual({d["decision"] for d in self.inspect([-4, 4]).values()}, {"unresolved"})
        ranked = self.inspect([2, 9])
        self.assertEqual(ranked["0"]["decision"], "mutual-nearest")
        self.assertNotIn("preferredOsmId", ranked["1"])
        self.assertEqual(self.inspect([0], sites=(-3, 3))["0"]["decision"], "unresolved")

    def test_opposite_control_veto_and_dates(self):
        rows = self.inspect([1, 8, 4], ["stop", "stop", "give_way"])
        self.assertEqual(rows["2"]["decision"], "stop-yield-conflict")
        self.assertTrue(rows["2"]["candidates"][0]["seenAfterOsmEdit"])
        self.assertEqual(rows["0"]["decision"], "contested-node")
        self.assertFalse(any("preferredOsmId" in d for d in rows.values()))


class PublicationTests(unittest.TestCase):
    def test_revision_binding_offline_replay_and_fresh_output(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            original, samples = folder/"pack.gz", folder/"samples.gz"
            w, s = tile_bounds(0, 0)[:2]
            rgb = np.full((80, 80, 3), 90, np.uint8)
            rgb[40, :] = 235
            image = Ortho((w, s, w+20, s+20), rgb, "image")
            street = dict(id="x0_y0", nodes=[], road=geo.geometry.mapping(geo.box(w, s, w+20, s+20)),
                          axes=[dict(axis="axis", pts=[[w+4, s+10], [w+16, s+10]], direction="both")])
            (folder/"x0_y0.json").write_bytes(encoded(street))
            plan = dict(kind="street-context-review", schemaVersion=1, crs=GRID["crs"], inspectionOnly=True,
                        tiles=[dict(id=street["id"], sha256=digest(encoded(street)))])
            plan["revision"] = digest(encoded(plan))
            (folder/"streets.json").write_bytes(encoded(plan))
            raw = review_tile(survey(street, [street], image, [], [], [], None), [])
            flag_overlaps([raw])
            raw["paint"][0].pop("profile")
            pack = dict(kind="regional-road-review", schemaVersion=1, crs=GRID["crs"], inspectionOnly=True,
                        sources=dict(streetRevision=plan["revision"]), attribution=["fixture"],
                        tiles=[raw], totals=totals([raw]))
            pack["revision"] = digest(encoded(pack))
            original.write_bytes(gzip.compress(encoded(pack)))
            recovery = Recovery(pack, folder, None)
            with self.assertRaisesRegex(ValueError, "Incomplete"):
                recovery.save(samples)
            with self.assertRaisesRegex(ValueError, "Wrong imagery"):
                recovery.measure(street["id"], Ortho(image.bounds, rgb, "changed"))
            recovery.measure(street["id"], image)
            recovery.save(samples)
            result = publish(original, folder/"first", samples)
            self.assertEqual(result, publish(original, folder/"again", samples))
            self.assertEqual(result["totals"]["candidate/solid"], 1)
            self.assertEqual(result["totals"]["profiledLines"], 1)
            self.assertEqual(result["totals"]["sectorsWithImage"], 1)
            path = folder/"first"/"x0_y0.json"
            self.assertEqual(digest(path.read_bytes()), result["tiles"][0]["sha256"])
            self.assertTrue(read(path)["inspectionOnly"])
            with self.assertRaisesRegex(ValueError, "fresh"):
                publish(original, folder/"first", samples)
            with self.assertRaisesRegex(ValueError, "Mismatched"):
                attach(dict(pack, revision="unrelated"), samples)
            corrupt = json.loads(gzip.decompress(samples.read_bytes()))
            corrupt["profiles"].clear()
            samples.write_bytes(gzip.compress(encoded(corrupt)))
            with self.assertRaisesRegex(ValueError, "Mismatched"):
                publish(original, folder/"failed", samples)
            self.assertFalse((folder/"failed").exists())
