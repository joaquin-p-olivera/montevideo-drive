from argparse import Namespace
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

from regional_campaign import atomic, seal
from regional_pilot import NoCoverage
from regional_reconstruction_campaign import plan, process
from regional_reconstruction_delivery import compare, rebuild
from regional_reconstruction_package import apply_map, mount, publish
from regional_world import digest, read


class Campaign(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.tile = dict(id="x0_y0", origin=[0, 0, 0], assets=dict(buildings=dict(sha256="base", path="body")),
                         facadeLods=dict(near=dict(path="original")))
        self.files = {"original": "original.glb", "body": "original-shell.glb"}
        self.layers = [dict(owner="x0_y0", path="original"), dict(owner="x0_y0", path="body"),
                       dict(owner="x1_y0", path="body")]
        self.folder = self.root/"x0_y0/package"
        self.review = self.folder.parent/"review"
        self.review.mkdir(parents=True)
        self.survey = seal(dict(integration="source", sector="x0_y0", origin=[0, 0, 0], attribution=["test"],
                                location=dict(landmarks=[])))
        self.wall = dict(kind="facade", id="a"*24, decision="accepted", changes=[], tintSRGB=[.5]*3,
                         material="concrete")
        self.report = dict(kind="regional-reconstruction", inspectionOnly=True, sector="x0_y0", origin=[0, 0, 0],
                           survey=self.survey["revision"], integration="source", decisions=[self.wall,
                           dict(id="b"*24, kind="sign", decision="surface-mismatch")], accepted=[self.wall["id"]],
                           shell=dict(path="shell.glb", sourceSha256="base", sha256=digest(b"shell")),
                           near=dict(path="near.glb", sha256=digest(b"near"), ranges={}))
        (self.review/"near.glb").write_bytes(b"near")
        (self.review/"shell.glb").write_bytes(b"shell")

    def publish(self):
        return publish(self.folder, self.survey, seal(self.report), self.tile)

    def test_canonical_sectors_and_budget(self):
        manifest = dict(sectors=["x0_y0", "x1_y0"])
        self.assertEqual(plan(manifest, "x1_y0, x0_y0", 16), ["x1_y0", "x0_y0"])
        for keys, frames in [("x0_y0,x0_y0", 3), ("x2_y0", 5), ("../x1_y0", 3),
                             ("x0_y0", 1), ("x0_y0", 17), ("x0_y0,", 4)]:
            with self.assertRaises(ValueError):
                plan(manifest, keys, frames)

    def test_only_missing_coverage_is_skipped(self):
        args = Namespace(out=self.root)
        with patch("regional_pilot.run", side_effect=NoCoverage("No photos")):
            self.assertEqual(process(args, "x0_y0", "token", None)["status"], "no-coverage")
        with patch("regional_pilot.run", side_effect=ValueError("Bad model")):
            with self.assertRaisesRegex(ValueError, "Bad model"):
                process(args, "x0_y0", "token", None)

    def test_unchanged_sectors_emit_no_mesh(self):
        self.report.update(decisions=[], accepted=[])
        self.report.pop("near")
        self.assertIsNone(self.publish())
        self.assertFalse(self.folder.exists())

    def test_accepted_facade_replaces_only_near_layers_and_rolls_back(self):
        original = deepcopy((self.tile, self.files, self.layers))
        revision = self.publish()
        index = seal(dict(kind="regional-near-map", integration="source", inspectionOnly=True,
                          results=[dict(sector="x0_y0", status="applied", package=revision)]))
        (self.root/"map").mkdir()
        self.folder.rename(self.root/"map/x0_y0")
        self.folder = self.root/"map/x0_y0"
        atomic(self.root/"map/map.json", index)
        files, layers = apply_map(self.root/"map", index["revision"], "source", self.tile, self.files, self.layers)
        self.assertEqual([x["path"] for x in layers], ["near.glb", "shell.glb", "body"])
        self.assertEqual(files["near.glb"].read_bytes(), b"near")
        self.assertEqual((self.tile, self.files, self.layers), original)
        other = dict(self.tile, id="x1_y0")
        self.assertEqual(apply_map(self.root/"map", index["revision"], "source", other, self.files, self.layers),
                         (self.files, self.layers))
        self.assertEqual(set(p.name for p in self.folder.iterdir()), {"near.glb", "shell.glb", "package.json"})

    def test_tampered_model_manifest_and_wrong_owner(self):
        revision = self.publish()
        for source, tile in [("other", self.tile), ("source", dict(self.tile, id="x2_y0"))]:
            with self.assertRaisesRegex(ValueError, "does not match"):
                mount(self.folder, revision, source, tile, self.files, self.layers)
        (self.folder/"near.glb").write_bytes(b"damaged")
        with self.assertRaisesRegex(ValueError, "Damaged"):
            mount(self.folder, revision, "source", self.tile, self.files, self.layers)
        path = self.folder/"package.json"
        atomic(path, dict(read(path), assets={}))
        with self.assertRaisesRegex(ValueError, "revision"):
            mount(self.folder, revision, "source", self.tile, self.files, self.layers)

    def test_no_unapproved_payload(self):
        self.report["accepted"].append("b"*24)
        with self.assertRaisesRegex(ValueError, "Inconsistent"):
            self.publish()

    def test_additive_street_model(self):
        key = "c"*24
        track = dict(id=key, owner="x0_y0", kind="signal", refinement=dict(stable=True))
        self.survey["location"]["landmarks"].append(track)
        self.survey = seal({k: v for k, v in self.survey.items() if k != "revision"})
        name = "accepted/"+key+".glb"
        (self.review/"accepted").mkdir()
        (self.review/name).write_bytes(b"post")
        self.report.pop("near")
        self.report.pop("shell")
        self.report.update(survey=self.survey["revision"], accepted=[key], decisions=[dict(
            track, decision="accepted", surface=dict(compatible=True), model=dict(path=name, sha256=digest(b"post")))])
        revision = self.publish()
        files, layers = mount(self.folder, revision, "source", self.tile, self.files, self.layers)
        self.assertEqual(layers[:-1], self.layers)
        self.assertEqual(files[layers[-1]["path"]].read_bytes(), b"post")

    def test_protect_measured_walls_and_openings(self):
        wall = dict(wallId=self.wall["id"], appearanceSource="measured",
                    openings=[dict(kind="window", status="measured")])
        self.wall["changes"] = [dict(index=0, nearRectM=[0, 0, 3, 3])]
        with self.assertRaisesRegex(ValueError, "Measured"):
            rebuild([wall], dict(walls=[self.wall]))
        wall["appearanceSource"] = "procedural"
        with self.assertRaisesRegex(ValueError, "Protected"):
            rebuild([wall], dict(walls=[self.wall]))

    def test_packaged_render_comparison(self):
        pixels = np.zeros((10, 10, 3), np.uint8)
        Image.fromarray(pixels).save(self.review/"1-after.png")
        self.assertEqual(compare({"1": pixels}, self.review)[0]["mae"], 0)
        pixels[2, 2] = 250
        self.assertGreater(compare({"1": pixels}, self.review)[0]["changedFraction"], .005)

    def test_paired_rms_counts_each_observation_and_includes_held_tracks(self):
        from regional_reconstruction_delivery import summarize
        tracks = [dict(support=["1", "2"], rmsPx=1., refinement=dict(initialRmsPx=2., reason="supported")),
                  dict(support=["3", "4", "5"], rmsPx=3., refinement=dict(initialRmsPx=3., reason="geometry"))]
        source = seal(dict(sector="x0_y0", integration="source", frames=["1", "2", "3", "4", "5"],
                           location=dict(observations=7, landmarks=tracks)))
        report = seal(dict(self.report, survey=source["revision"]))
        atomic(self.folder.parent/"survey/report.json", source)
        atomic(self.review/"report.json", report)
        rows = [dict(sector="x0_y0", status="packaged", survey=source["revision"], review=report["revision"])]
        result = summarize(self.root, dict(results=rows, integration="source"), [dict(status="render-mismatch")])
        self.assertEqual(result["supportObservations"], 5)
        self.assertAlmostEqual(result["finalRmsPx"], np.sqrt(29/5))
        self.assertEqual(result["decisions"]["accepted"], 1)
        self.assertFalse(result["applied"])

    def test_reuse_only_matching_sealed_prefix(self):
        from regional_reconstruction_campaign import restore
        out = self.root/"new"
        report = seal(dict(self.report, accepted=[], decisions=[]))
        atomic(self.folder.parent/"survey/report.json", self.survey)
        atomic(self.review/"report.json", report)
        rows = [dict(sector=self.tile["id"], status="unchanged", survey=self.survey["revision"],
                     review=report["revision"], package=None)]
        ids = ["x0_y0", "x1_y0"]
        state = seal(dict(kind="regional-reconstruction-campaign", complete=False, sectors=ids,
                          integration="source", framesPerSector=16, results=rows))
        atomic(self.root/"campaign.json", state)
        args = Namespace(checkpoint=self.root, checkpoint_revision=state["revision"],
                         revision="source", frames=16, out=out)
        with self.assertRaisesRegex(ValueError, "Different campaign"):
            restore(args, ids[::-1])
        args.frames = 8
        with self.assertRaisesRegex(ValueError, "Different campaign"):
            restore(args, ids)
        args.frames = 16
        self.assertEqual(restore(args, ids), rows)
        self.assertEqual(read(out/"x0_y0/review/report.json"), report)
        self.assertFalse((out/"x1_y0").exists())
        atomic(self.review/"report.json", dict(report, integration="other"))
        with self.assertRaisesRegex(ValueError, "revision"):
            restore(args, ids)

    def test_incompatible_facades_leave_original_layers_intact(self):
        from regional_reconstruction import stage
        tile = dict(self.tile, assets=dict(streets=dict(path="road")),
                    facadeLods=dict(near=dict(path="original", sha256=digest(b"old"))))
        diagnostics = {}
        layers = deepcopy(self.layers)
        with patch("regional_reconstruction.surface.surfaces", return_value=(None, None)), \
             patch("regional_reconstruction.fit", return_value=[(self.wall, {})]), \
             patch("regional_reconstruction.facades", return_value=(b"new", {}, {})):
            result = stage(self.root, tile, {"road": None}, layers, [{}], {}, {}, [], diagnostics)
        self.assertEqual(result, ([], set(), {}, []))
        self.assertEqual(self.layers, layers)
        self.assertEqual(diagnostics["walls"], [self.wall["id"]])
        self.assertEqual(diagnostics["reason"], "facade-baseline-mismatch")
