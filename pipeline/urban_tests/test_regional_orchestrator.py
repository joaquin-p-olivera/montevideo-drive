import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import subprocess

from regional_batch import select_region
from regional_orchestrator import (make_plan,partition,validate_plan,stage_sources,run_stage,
                                   seed,recover,cached_package,execute,fingerprint)
from regional_world import encoded

CAT={"sheetCount":1,"sheets":[{"id":"test","url":"https://example.com/a","bounds":[570000,6130000,585000,6150000]}]}
def select(name):return select_region(name,project=lambda *_:(573863.38,6137117.68))
def plan(epoch="lidar2024-wfs-pilot-v1",refresh=()):
    return make_plan(CAT,"centro-square",epoch,recipe_hashes={"test":"a"},region_selector=select,refresh=refresh)

class OrchestratorTest(unittest.TestCase):
    def test_pilot_and_stable_batch_partition(self):
        p=validate_plan(plan())
        self.assertEqual(p["targetTiles"],16)
        self.assertEqual(p["targetAreaM2"],1048576)
        self.assertEqual(p["newTiles"],10)
        self.assertEqual(p["includedTiles"],6)
        self.assertEqual(sorted(len(b["indices"]) for b in p["batches"][3:]),[2,4,4])
        self.assertEqual(p,plan())
        self.assertEqual(p["blockedSingletons"],[])
        self.assertEqual(partition({(3,4)},2),([],[[3,4]]))
        p["batches"][0]["id"]="false"
        with self.assertRaises(ValueError): validate_plan(p)

    def test_expansion_keeps_every_pilot_batch_and_selects_32_new_cores(self):
        p=validate_plan(make_plan(CAT,"centro-ciudad-vieja","epoch",
                                 recipe_hashes={"test":"a"},region_selector=select))
        previous=plan()
        self.assertTrue(p["requireFrozenSeed"])
        self.assertEqual((p["targetTiles"],p["targetAreaM2"],p["includedTiles"],p["newTiles"]),
                         (48,3145728,16,32))
        self.assertEqual(p["blockedSingletons"],[])
        self.assertEqual({b["id"]:b["indices"] for b in p["batches"][:6]},
                         {b["id"]:b["indices"] for b in previous["batches"]})
        self.assertTrue(all(b["params"].get("seedRevision") for b in p["batches"][:6]))
        self.assertEqual(len(p["batches"]),15)
        self.assertEqual(sum("recovery" in b["params"] for b in p["batches"]),7)
        self.assertEqual(sum(len(b["indices"]) for b in p["batches"]),50)
        self.assertIn([-32,-12],p["targetIndices"]) # Mercado del Puerto cell
        self.assertIn([-29,-12],p["targetIndices"]) # Plaza Matriz cell
        self.assertIn([-27,-12],p["targetIndices"]) # Plaza Independencia cell

    def test_explicit_target_rejects_omitted_preserved_core_and_duplicate(self):
        from regional_orchestrator import SPEC
        for mode in ("omitted","duplicate","seed-missing"):
            spec=json.loads(SPEC.read_text())
            item=spec["targets"]["centro-ciudad-vieja"]
            if mode=="omitted": item["indices"].remove([-25,-12])
            elif mode=="duplicate": item["indices"].append(item["indices"][0])
            else: item["frozenSeed"]["regions"].pop("centro")
            with tempfile.TemporaryDirectory() as tmp:
                path=Path(tmp)/"spec.json";path.write_text(json.dumps(spec))
                with self.assertRaises(ValueError):
                    make_plan(CAT,"centro-ciudad-vieja","epoch",spec=path,
                              recipe_hashes={"test":"a"},region_selector=select)

    def test_explicit_fresh_rectangles_keep_other_batch_fingerprints(self):
        from regional_orchestrator import SPEC
        spec=json.loads(SPEC.read_text())
        item=spec["targets"]["centro-square"]
        before=plan()
        fresh=[b for b in before["batches"] if b["id"].startswith("tile-")]
        item["freshBatches"]=[b["indices"] for b in fresh]
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"spec.json"
            path.write_text(json.dumps(spec))
            same=make_plan(CAT,"centro-square","lidar2024-wfs-pilot-v1",spec=path,
                           recipe_hashes={"test":"a"},region_selector=select)
            self.assertEqual(before,same)
            item["freshBatches"].pop()
            path.write_text(json.dumps(spec))
            with self.assertRaises(ValueError):
                make_plan(CAT,"centro-square","lidar2024-wfs-pilot-v1",spec=path,
                          recipe_hashes={"test":"a"},region_selector=select)

    def test_explicit_recovery_is_pinned_and_rejects_wrong_receipt(self):
        p=make_plan(CAT,"centro-ciudad-vieja","epoch",recipe_hashes={"test":"a"},region_selector=select)
        b=next(b for b in p["batches"] if "recovery" in b["params"])
        pin=b["params"]["recovery"]
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);source=root/"packages"/b["id"]/pin["fingerprint"];source.mkdir(parents=True)
            (source/"receipt.json").write_text(json.dumps({"origin":"built","fingerprint":pin["fingerprint"],
                                                         "revision":"wrong"}))
            with self.assertRaises(ValueError):
                recover({"batches":[b]},root/"state",root/"packages")
        fresh=make_plan(CAT,"centro-ciudad-vieja","epoch",recipe_hashes={"test":"a"},region_selector=select,refresh=[b["id"]])
        self.assertNotIn("recovery",next(x for x in fresh["batches"] if x["id"]==b["id"])["params"])

    def test_epoch_refresh_changes_only_selected_batch(self):
        before=plan(); name=before["batches"][3]["id"]
        after=plan("new-wfs-epoch",[name])
        self.assertEqual([b["id"] for a,b in zip(before["batches"],after["batches"])
                          if a["fingerprint"]!=b["fingerprint"]],[name])

    def test_source_dedup_and_corruption(self):
        p=plan(); calls=[]
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            def download(s,path):
                calls.append(s["id"])
                if path.exists(): return "cached"
                path.write_bytes(b"real bytes");return "downloaded"
            r,e=stage_sources(p["batches"],root,download)
            self.assertEqual(calls,["test"]);self.assertEqual(e,{})
            only=next(root.glob("*.laz"));only.write_bytes(b"wrong")
            again,e=stage_sources(p["batches"],root,download)
            self.assertEqual(again["test"]["sha256"],r["test"]["sha256"])
            self.assertEqual(again["test"]["status"],"downloaded")
            self.assertTrue(list(root.glob("*.invalid-*")))
            self.assertEqual(e,{})

    def test_checkpoints_resume_after_failure_and_corruption(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            calls=[]; fail=True
            def runner(command,**kwargs):
                name=command[0];calls.append(name)
                dest=root/name;dest.mkdir()
                (dest/"file").write_text(name)
                if name=="urban" and fail: raise subprocess.CalledProcessError(1,command)
            key,action=run_stage(root,"area","input",["area"],runner)
            self.assertEqual(action,"built")
            with self.assertRaises(subprocess.CalledProcessError):run_stage(root,"urban",key,["urban"],runner)
            self.assertFalse((root/"urban.json").exists())
            fail=False
            key2,action=run_stage(root,"area","input",["area"],runner)
            self.assertEqual((key2,action),(key,"reused"))
            key3,action=run_stage(root,"urban",key2,["urban"],runner)
            self.assertEqual(action,"built")
            self.assertEqual(calls,["area","urban","urban"])
            (root/"area"/"file").write_text("corrupt")
            self.assertEqual(run_stage(root,"area","input",["area"],runner)[1],"built")
            self.assertNotEqual(run_stage(root,"area","different-input",["area"],runner)[0],key)
            self.assertTrue(list(root.glob("urban.invalid-*")))

    def test_source_failure_is_per_sheet(self):
        p=plan()
        with tempfile.TemporaryDirectory() as temp:
            def fail(*_):raise RuntimeError("unavailable")
            ready,errors=stage_sources(p["batches"],Path(temp),fail)
            self.assertEqual(ready,{});self.assertEqual(errors,{"test":"unavailable"})

if __name__=="__main__":unittest.main()
