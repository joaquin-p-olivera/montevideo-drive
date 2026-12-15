import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import regional_distributed as d
import regional_orchestrator as o
from regional_world import GRID, VERTICAL, encoded, digest


CAT = {"sheetCount": 2, "sheets": [
    {"id":"west","url":"https://example.com/w","bounds":[570000,6130000,580500,6150000]},
    {"id":"east","url":"https://example.com/e","bounds":[580400,6130000,585000,6150000]}]}


def pilot(root):
    spec = root/"spec.json"
    spec.write_text(json.dumps({"schemaVersion":1,"gridCrs":GRID["crs"],"targets":{"pilot":{
        "minIndex":[0,-9],"maxIndexExclusive":[10,-8],
        "includeRegions":["base"],"maxBatchSide":2,"requireFrozenSeed":True,
        "frozenSeed":{"combinedRevision":"a"*64,"regions":{"base":"b"*64}}}}}))
    return o.make_plan(CAT,"pilot","test",spec,recipe_hashes={"test":"a"},
                       region_selector=lambda name:{"indices":[[0,-9],[1,-9]]})


def fixture_package(root,b,source_value="c"*64):
    """Minimal content-addressed fixture exercises package/receipt verification."""
    root.mkdir(parents=True)
    def asset(v,folder,ext):
        raw=encoded(v); sha=digest(raw); path=f"{folder}/{sha}.{ext}"
        (root/folder).mkdir(exist_ok=True); (root/path).write_bytes(raw)
        return {"path":path,"sha256":sha,"bytes":len(raw)}
    ids=[o.grid.tile_id(*i) for i in b["indices"]]
    tiles=[{"id":k,"assets":{layer:asset([layer,k],"assets","glb") for layer in o.LAYERS},
            "metadata":{m:asset([m,k],"metadata","json") for m in ("area","urban","props")},
            "coverage":{"buildings":0,"props":0}} for k in ids]
    reports={m:asset({"sectors":[{"id":k} for k in ids],"passed":True,
                      "seams":[{"passed":True}]},"metadata","json") for m in ("area","urban","props")}
    c={"kind":"regional-world","schemaVersion":1,"grid":GRID,"verticalReference":VERTICAL,
       "tiles":tiles,"reports":reports,"footprints":asset([],"metadata","json")}
    c["revision"]=o.fingerprint(c)
    (root/"world.json").write_bytes(encoded(c))
    hashes={s["id"]:source_value for s in b["sourcePlan"]["sources"]}
    o.install_receipt(root,b,c,"built",hashes)
    return c,hashes


def artifacts(root,plan,schedule,conflicting=False):
    byid={b["id"]:b for b in plan["batches"]}
    for i,s in enumerate(schedule["shards"]):
        folder=root/("regional-worker-"+s["id"])
        statuses=[]
        for name in s["batches"]:
            b=byid[name]; p=folder/"packages"/name/b["fingerprint"]
            c,h=fixture_package(p,b,"d"*64 if conflicting and i==1 else "c"*64)
            statuses.append({"id":name,"state":"built","fingerprint":b["fingerprint"],
                             "quality":o.summary(p,c),"sourceHashes":h,"origin":"built"})
        o.lc.write_json(folder/"result.json",{"kind":"regional-worker-result","schemaVersion":1,
            "planRevision":plan["revision"],"scheduleRevision":schedule["revision"],"shard":s["id"],
            "passed":True,"sourceErrors":{},"sources":{},"batches":statuses,
            "started":"2026-01-01T00:00:00+00:00","finished":"2026-01-01T00:01:00+00:00","seconds":60})


class DistributedTests(unittest.TestCase):
    def test_schedule_balanced_complete_deterministic_and_tamper_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=pilot(Path(tmp))
            for n in (1,2,4,8):
                s=d.schedule(p,n)
                self.assertEqual(s,d.schedule(p,n))
                self.assertEqual(len(s["shards"]),min(n,4))
                self.assertEqual(sum(x["tiles"] for x in s["shards"]),8)
                self.assertNotIn("base",[k for x in s["shards"] for k in x["batches"]])
                self.assertEqual(len({k for x in s["shards"] for k in x["batches"]}),4)
            s["shards"][0]["batches"]=[]
            with self.assertRaises(ValueError):d.validate_schedule(p,s)
            with self.assertRaises(ValueError):d.schedule(p,9)

    def test_artifacts_reject_wrong_revision_missing_worker_corruption_and_conflicting_sources(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);p=pilot(root);s=d.schedule(p,4)
            ar=root/"artifacts";artifacts(ar,p,s)
            status,packages,hashes,metrics=d.validate_workers(p,s,ar)
            self.assertEqual(len(packages),4)
            self.assertEqual(d.timing(metrics)["peakOverlappingBuildWorkers"],4)
            b=s["shards"][0]; path=ar/("regional-worker-"+b["id"])/"result.json"
            good=path.read_bytes(); corrupt=json.loads(good);corrupt["scheduleRevision"]="x"
            o.lc.write_json(path,corrupt)
            with self.assertRaises(ValueError):d.validate_workers(p,s,ar)
            path.write_bytes(good)
            pth=next(packages[b["batches"][0]].glob("assets/*.glb"));pth.write_bytes(b"bad")
            with self.assertRaises(ValueError):d.validate_workers(p,s,ar)
            path.parent.rename(root/"moved")
            with self.assertRaises(ValueError):d.validate_workers(p,s,ar)
            ar2=root/"conflicting";artifacts(ar2,p,s,True)
            with self.assertRaisesRegex(ValueError,"Different LAZ content"):d.validate_workers(p,s,ar2)

    def test_worker_can_import_exact_prior_artifact_after_repartition(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);p=pilot(root);s=d.schedule(p,4)
            prior=root/"prior";artifacts(prior,p,s)
            # New schedule changes shard membership, not batch fingerprints.
            after=d.schedule(p,2);shard,batches=d.selected_batches(p,after,after["shards"][0]["id"])
            with patch.object(o,"stage_sources") as stage,patch.object(o,"build_batch") as build:
                r=d.run_worker(p,after,shard["id"],root/"state",root/"cache","unused",root/"out",prior)
                self.assertTrue(r["passed"])
                self.assertTrue(all(b["state"]=="reused" and b["recovery"]=="prior-worker-artifact" for b in r["batches"]))
                stage.assert_not_called();build.assert_not_called()

    def test_pinned_recovery_across_recipe_change_and_repartition(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);p=pilot(root);s=d.schedule(p,4)
            prior=root/"prior";artifacts(prior,p,s)
            _,packages,hashes,_=d.validate_workers(p,s,prior)
            pins={}
            for b in p["batches"]:
                b["params"]["recipe"]={"test":"new"}
                if b["id"] in packages:
                    pins[b["id"]]={"fingerprint":b["fingerprint"],
                        "revision":o.read(packages[b["id"]]/"world.json")["revision"]}
                    b["params"]["recovery"]=pins[b["id"]]
                b["fingerprint"]=o.fingerprint(b["params"])
            p["revision"]=o.fingerprint({k:v for k,v in p.items() if k!="revision"})
            after=d.schedule(p,2,shared=True)
            receipts=root/"receipts"
            for job in after["sourceJobs"]:
                folder=receipts/("regional-source-receipt-"+job["id"]);folder.mkdir(parents=True)
                o.lc.write_json(folder/"receipt.json",d.pool.receipt(p,after,job,"cached",hashes[job["id"]],123))
            with patch.object(d.pool,"stage_for_worker") as stage,patch.object(o,"build_batch") as build:
                for shard in after["shards"]:
                    folder=root/"after"/("regional-worker-"+shard["id"])
                    r=d.run_worker(p,after,shard["id"],root/"state",root/"cache","unused",folder,prior,receipts,lambda *_:None)
                    self.assertTrue(r["passed"])
                    self.assertTrue(all(b["state"]=="reused" and b["origin"]=="certified-recovery" for b in r["batches"]))
                stage.assert_not_called();build.assert_not_called()
                status,imported,actual_hashes,_=d.validate_workers(p,after,root/"after",receipts)
                self.assertEqual(actual_hashes,hashes)
                self.assertEqual({k:r["quality"]["revision"] for k,r in status.items()},
                                 {k:pin["revision"] for k,pin in pins.items()})
                for name,path in imported.items():
                    receipt=o.read(path/"receipt.json")
                    self.assertEqual(receipt["recoveredFingerprint"],pins[name]["fingerprint"])
                    self.assertEqual((path/"world.json").read_bytes(),(packages[name]/"world.json").read_bytes())
                # A missing approved package must never silently rebuild under a new recipe.
                shard=after["shards"][0]
                bad=d.run_worker(p,after,shard["id"],root/"empty-state",root/"cache","unused",root/"missing",None,receipts,lambda *_:None)
                self.assertFalse(bad["passed"])
                stage.assert_not_called();build.assert_not_called()

    def test_recovery_rejects_wrong_pinned_revision(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);p=pilot(root);s=d.schedule(p,4)
            prior=root/"prior";artifacts(prior,p,s)
            b=next(b for b in p["batches"] if "seedRevision" not in b["params"])
            b["params"]["recovery"]={"fingerprint":b["fingerprint"],"revision":"f"*64}
            b["fingerprint"]=o.fingerprint(b["params"])
            with self.assertRaisesRegex(ValueError,"pinned recovery revision"):
                d.import_prior_package(prior,root/"target",b)
            self.assertFalse((root/"target").exists())

    def test_worker_retry_reuses_exact_package_without_downloading(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);p=pilot(root);s=d.schedule(p,4)
            shard,batches=d.selected_batches(p,s,s["shards"][0]["id"]); state=root/"state"
            for b in batches: fixture_package(o.package_path(state,b),b)
            with patch.object(o,"stage_sources") as stage,patch.object(o,"build_batch") as build:
                r=d.run_worker(p,s,shard["id"],state,root/"cache","unused",root/"out")
                self.assertTrue(r["passed"])
                self.assertTrue(all(b["state"]=="reused" for b in r["batches"]))
                stage.assert_not_called();build.assert_not_called()


if __name__ == "__main__":
    unittest.main()
