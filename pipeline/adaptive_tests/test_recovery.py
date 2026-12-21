"""Recovery must improve confidence without replacing any historical reading."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np
from shapely import box

import regional_adaptive as job
import regional_adaptive_recovery as recovery
import regional_fronts as fronts
import regional_revisit_views as views
from regional_world import GRID, read


STAMP = 1690000000000
DAY = 86400000


def sample(k):
    return {"id": str(k), "rotation": True, "date": recovery.capture_day(STAMP),
            "captured_at": STAMP, "samples": 40, "xy": (k*3., 0.), "chroma": np.ones(3),
            "rel": 1., "brick": .01}


def limited():
    ends = [[0.,0.], [5.,0.]]
    wid = job.digest(job.encoded(["b", ends]))[:24]
    return dict(job.survey.summarize([sample(1), sample(2)]), buildingId="b",
                endpoints=ends, wallId=wid, frontage="likely-street", openings=[])


class Evidence(unittest.TestCase):
    def test_separation_dates_agreement_and_source_history(self):
        old = limited()
        samples = [sample(i) for i in (3,4,5)]
        rows = recovery.receipt(old, samples)
        self.assertEqual(rows, recovery.receipt(old, reversed(samples)))
        self.assertEqual(rows[0]["xy"], [0.,0.])
        self.assertFalse(recovery.receipt(old, samples[:2]))
        for invalid in (dict(id="1"), dict(id=rows[1]["id"]), dict(rotation=False),
                        dict(xy=rows[1]["xy"]), dict(samples=0), dict(captured_at=0),
                        dict(captured_at=STAMP-DAY), dict(captured_at=STAMP+91*DAY),
                        dict(chroma=[1.,1.,1.1])):
            with self.subTest(invalid=invalid):
                self.assertFalse(recovery.confirms(old, [dict(rows[0], **invalid), *rows[1:]]))
        for invalid in (dict(confidence="higher"), dict(estimatedMaterial="brick"),
                        dict(rgb=[.3]*3), dict(tintSRGB=[.4]*3), dict(frontage="unconfirmed")):
            self.assertFalse(recovery.confirms(dict(old, **invalid), rows))
        with self.assertRaises(ValueError):
            recovery.validate([old], {old["wallId"]:rows}, {"3","4"})

    def test_missing_pair_and_shared_check_under_hard_budget(self):
        images = {str(k):dict(computed_compass_angle=0, captured_at=STAMP, n=k) for k in range(9)}
        positions = {k:(v["n"]*3.,0.) for k,v in images.items()}
        visible = {"0":{1,2,3}, "1":{1}, "2":{1,2,3}, "3":{2,3}, "4":{2,3}}
        chosen = set()
        recovery.supplement(images, positions, visible, {2:"",3:""}, chosen, 3)
        self.assertEqual(len(chosen), 3)
        self.assertNotIn("1", chosen)
        with patch.object(job.survey, "location", side_effect=lambda x:(3*x["n"],0)), \
             patch.object(views.world_grid, "tile_id", return_value="s"), \
             patch.object(job.survey, "visible_candidates", side_effect=lambda x,*_: visible.get(str(x["n"]),set())):
            keys, pairs = views.select(images, {"0"}, {"s"}, None, None, 5, {2:limited(),3:limited()})
            self.assertEqual((keys, pairs), (["1","2","3","4"], 1))
            self.assertEqual(views.select(images, {"0"}, {"s"}, None, None, 2, {2:limited(),3:limited()}),
                             (["1","2"], 1))

    def test_retry_alternate_rays_only_after_unproductive_pass(self):
        targets = (np.array([7]), np.array([[0.,0.]]), np.array([[8.,0.]]), np.array([[0.,1.]]))
        images = {str(k):dict(computed_compass_angle=0, captured_at=STAMP, n=k) for k in range(3)}
        def probe(item, xy, segments, obstacles):
            return {7} if segments[2][0][0] == 4 else set()
        with patch.object(job.survey, "location", side_effect=lambda x:(3*x["n"],0)), \
             patch.object(views.world_grid, "tile_id", return_value="s"), \
             patch.object(job.survey, "visible_candidates", side_effect=probe):
            args = images, set(), {"s"}, targets, None, 3
            self.assertEqual(views.select(*args), ([],0))
            self.assertEqual(views.select(*args, retry=True), (["0","1","2"],1))


class Replay(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.wall = limited()
        self.wid = self.wall["wallId"]
        self.bounds = fronts.tile_bounds(0,0)
        self.tile = dict(id="x0_y0", buildingIds=["b"], index=[0,0], bounds=self.bounds,
                         origin=[*self.bounds[:2],0])
        self.sid = self.tile["id"]
        self.owners = {"b": ({"owner":self.sid, "parcel":"one"}, box(0,0,5,5))}
        self.scene = SimpleNamespace(tiles=[self.tile], buildings=self.owners)
        self.prior = job.campaign.seal(dict(kind="regional-wall-observations", schemaVersion=1,
            crs=GRID["crs"], worldRevision="w", walls=[self.wall], buildings=[{"buildingId":"b"}],
            tiles=[dict(tile=self.sid, truncated=True, selected=0, newSegments=0)]))
        self.before = self.index(self.path/"index", self.prior)
        _,self.plan,self.targets = job.queue(self.path/"index",self.prior,{self.sid:self.tile},"w",6,96,0)

    def index(self, folder, prior):
        folder.mkdir()
        geom = [{"id":"b", "excluded":{}, "fronts":[dict(wallId=self.wid, endpoints=self.wall["endpoints"])]}]
        with patch.object(fronts, "cached", return_value=(geom,True)):
            return fronts.inventory(self.scene,"w",self.path/"cache",folder,prior)[0]

    def scan(self, control=True):
        ends = np.array(self.wall["endpoints"])
        segment = (0,*ends,np.array([0.,-1.]))
        scene = ((np.array([0]),ends[:1],ends[1:],np.array([[0.,-1.]])), [], [9], [0], None)
        data = [dict(id=str(i), computed_compass_angle=0, captured_at=STAMP, computed_rotation=[0,0,1]) for i in (3,4,5)]
        def setup(obj, name, **kwargs):
            mock = patch.object(obj, name, **kwargs)
            self.addCleanup(mock.stop)
            return mock.start()
        setup(job.survey, "context", return_value=(["b"],[segment],scene))
        setup(job.survey, "Terrain", return_value=None)
        setup(job.survey, "fetch", return_value={"data":data})
        setup(job.survey, "location", side_effect=lambda item: (float(item["id"])*3, 0.))
        setup(views.world_grid, "tile_id", return_value=self.sid)
        setup(job.survey, "visible_candidates", return_value={0})
        setup(job.survey, "stream_images", return_value=[(d,np.zeros((1,1,3))) for d in data])
        setup(job.survey.photos, "Camera", side_effect=lambda meta,*_:SimpleNamespace(c=np.array(
            [float(meta["id"])*3, 0., 2.])))
        setup(job.survey, "measure", return_value=[(0,np.ones(3),1.,40,.01)] if control else [])
        def measure(cam, image, scene, blockers, stats, sites, *, retry):
            sites[0] = dict(projected=40, retained=40)
            stats.update(neutralFallback=1, projected=40, retained=40)
            return [(0,np.ones(3),1.,40,.01)]
        setup(job.views.visibility, "inventory", return_value=None)
        setup(job.views.comparison.photometry, "measure", side_effect=measure)
        setup(job.survey, "road_index", return_value=None)
        result = job.views.scan(None,{self.sid:self.tile},self.owners,self.sid,self.plan,"mock",[self.wall],
                                self.targets[self.sid],{"1","2"},{self.wid:{}},None)
        part = job.campaign.seal({"campaign":self.plan["revision"], **result})
        job.campaign.validate_part(part,self.plan,self.sid,self.owners)
        job.validate_details(part,self.plan,{self.wid})
        return part

    def test_only_limited_wall_replayed_once_without_overwrite(self):
        self.assertEqual(self.plan["search"][self.sid], dict(depth=5,pages=96,retry=True,preflight=True))
        self.assertEqual(self.plan["owners"][0]["previousGap"], "no-selection")
        part = self.scan()
        self.assertEqual(part["report"]["newSegments"],0)
        self.assertEqual(part["report"]["confirmedColors"],1)
        self.assertEqual(part["details"],{})
        original = deepcopy(self.prior)
        def replay():
            return job.collect(self.prior,self.owners,self.plan,{self.sid:part},self.targets)
        result = replay()
        self.assertEqual(result,replay())
        self.assertEqual(original,self.prior)
        self.assertEqual(result["walls"],original["walls"])
        self.assertEqual(job.revisit.excluded_images(result),set("12345"))
        dest = self.path/"result"
        job.campaign.atomic(dest/"observations.json",result)
        updated = self.index(dest/"index",result)
        self.assertEqual(updated["totals"],self.before["totals"])
        self.assertEqual(job.audit.audit(self.prior,dest)["tintConfidence"],{"higher":1})
        before = job.load_fronts(self.path/"index",self.sid)[self.wid]
        after = job.load_fronts(dest/"index",self.sid)[self.wid]
        before["appearance"]["confidence"] = "higher"
        self.assertEqual(before,after)
        self.assertEqual(result["walls"][0]["confidence"],"limited")
        part["colorChecks"][self.wid][0]["id"] = "9"
        with self.assertRaisesRegex(ValueError,"Unsupported color"):
            replay()

    def test_diagnostic_replay_rejects_misattribution(self):
        part = self.scan()
        report = part["report"]
        totals = job.diagnostics.aggregate([report,report])
        self.assertEqual(totals["checks"], {"confirmed":2})
        self.assertEqual(totals["photos"]["checkOnly"],6)
        for key,value in (("checks", {self.wid:"notSelected"}), ("checks", {"unknown":"confirmed"}),
                          ("missing", {"singleView":1}), ("photos", {"checkOnly":2}),
                          ("photos", {"checkOnly":3,"history":-1,"notSelected":1})):
            bad = deepcopy(part)
            bad["report"]["diagnostics"][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                job.collect(self.prior,self.owners,self.plan,{self.sid:bad},self.targets)

    def test_replay_checks_replacement_samples_against_paired_views(self):
        part = self.scan()
        report = part["report"]
        report["inventory"] += 1
        report["search"]["uniqueImages"] += 1
        report["diagnostics"]["photos"]["notSelected"] = 1
        data = dict(tested=1, weak=1, alternatives=1, replaced=1, analyzed=1, analyzedIds=["3"], withSamples=1)
        report["diagnostics"]["preflight"] = data
        job.validate_diagnostics(part, {self.wid}, {self.wid}, self.plan["search"][self.sid], 6)
        totals = job.diagnostics.aggregate([report, report])["preflight"]
        self.assertEqual(totals["withSamples"], 2)
        self.assertNotIn("analyzedIds", totals)
        data["withSamples"] = 0
        with self.assertRaisesRegex(ValueError, "preflight outcomes"):
            job.validate_diagnostics(part, {self.wid}, {self.wid}, self.plan["search"][self.sid], 6)

    def test_publication_with_prior_details_and_diagnostics(self):
        part = self.scan()
        previous = job.campaign.seal({"review":{"index":self.before["revision"]},
                                      "walls":{self.wid:{"material":{"status":"review"}}}})
        job.campaign.atomic(self.path/"details.json",previous)
        args = SimpleNamespace(out=self.path/"published", index=self.path/"index", world=None,
                               cache=self.path/"cache", revision="w")
        def build(world,revision,cache,folder,observations):
            return self.index(folder,observations), 0
        with patch.object(fronts,"build",side_effect=build):
            job.publish(args,self.plan,self.before,self.prior,self.owners,{self.sid:part},self.targets)
        details = read(args.out/"details.json")
        self.assertEqual(details["walls"],previous["walls"])
        self.assertEqual(details["review"]["diagnostics"]["checks"],{"confirmed":1})
        self.assertEqual(details["review"]["historicalClippingReview"],[])
        paired = read(args.out/"comparison.json")
        retry = read(args.out/"resampling.json")
        self.assertEqual(retry["comparison"], paired["revision"])
        self.assertEqual(retry["summary"], details["review"]["resampling"])
        self.assertEqual(retry["sectors"], {self.sid:{}})
        self.assertEqual(len((args.out/"resampling.csv").read_text().splitlines()), 1)
        self.assertEqual(paired["summary"], details["review"]["comparison"])
        self.assertEqual(paired["summary"]["checks"]["both"], 1)
        self.assertEqual(paired["sectors"], {self.sid:part["comparison"]})
        self.assertEqual(paired["plan"], self.plan["revision"])
        self.assertEqual(paired["index"], details["review"]["index"])
        self.assertIn(self.wid, (args.out/"comparison.csv").read_text())
        self.assertNotIn("comparison", read(args.out/"observations.json")["tiles"][0])

    def test_independent_check_outcomes_and_replay(self):
        part = self.scan(control=False)
        target = part["comparison"]["walls"][self.wid]
        self.assertEqual((target["legacy"], target["adaptive"]), ("insufficientSamples","confirmed"))
        self.assertEqual(job.comparison.summarize({self.sid:part["comparison"]})["checks"]["adaptiveOnly"], 1)
        job.collect(self.prior,self.owners,self.plan,{self.sid:part},self.targets)
        for field, value in (("adaptive","chromaRange"), ("group","missing"), ("priority",True)):
            bad = deepcopy(part)
            bad["comparison"]["walls"][self.wid][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                job.collect(self.prior,self.owners,self.plan,{self.sid:bad},self.targets)
        del part["comparison"]
        with self.assertRaisesRegex(ValueError, "Incomplete paired"):
            job.collect(self.prior,self.owners,self.plan,{self.sid:part},self.targets)

    def test_checkpoint_cannot_exceed_budget(self):
        part = self.scan()
        part["report"]["search"]["pages"] = 97
        with self.assertRaisesRegex(ValueError,"recovery receipt"):
            job.collect(self.prior,self.owners,self.plan,{self.sid:part},self.targets)

    def test_priority_is_scoped_validated_and_cannot_jump_twice(self):
        last = self.prior["tiles"][0]
        last["diagnostics"] = {"checks":{self.wid:"notSelected", "obsolete":"notSelected"}}

        def refresh():
            self.prior.pop("revision")
            self.prior = job.campaign.seal(self.prior)
            self.before = self.index(self.path/self.prior["revision"], self.prior)
            _,self.plan,self.targets = job.queue(self.path/self.prior["revision"],self.prior,{self.sid:self.tile},"w",6,96,0,8)
            return self.plan["search"][self.sid]

        policy = refresh()
        self.assertEqual(policy["priority"], [self.wid])
        self.assertTrue(policy["expedite"])
        self.assertNotIn("preflight", policy)
        self.assertNotIn("controlLimit", policy)
        part = self.scan()
        report = part["report"]
        job.collect(self.prior,self.owners,self.plan,{self.sid:part},self.targets)
        self.assertEqual(job.comparison.summarize({self.sid:part["comparison"]})["priority"]["both"], 1)
        self.assertEqual(job.diagnostics.aggregate([report], self.plan["search"])["priority"],
                         dict(planned=1, available=1, baseline=1, selected=1, confirmed=1))
        for change in (dict(selected=2),dict(available=0),dict(baseline=True),dict(expedite=False)):
            bad = deepcopy(part)
            bad["report"]["diagnostics"]["priority"].update(change)
            with self.subTest(change=change), self.assertRaisesRegex(ValueError,"priority"):
                job.collect(self.prior,self.owners,self.plan,{self.sid:bad},self.targets)
        last["diagnostics"]["priority"] = dict(report["diagnostics"]["priority"])
        self.assertFalse(refresh()["expedite"])
        last["diagnostics"]["checks"][self.wid] = "dateWindow"
        policy = refresh()
        self.assertNotIn("priority", policy)
        self.assertEqual(policy["controlLimit"], 6)
