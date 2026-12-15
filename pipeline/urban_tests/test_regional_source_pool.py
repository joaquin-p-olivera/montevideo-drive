"""Shared source transport tests do not need network or a valid point cloud."""
import json
from pathlib import Path
import shutil
import struct
import tempfile
import unittest
from unittest.mock import patch

import regional_distributed as d
import regional_source_pool as pool
import regional_orchestrator as o
from test_regional_distributed import pilot, artifacts, fixture_package


def fixture_laz(sid):
    raw=bytearray(256)
    raw[:4]=b"LASF"
    struct.pack_into("<HI",raw,94,227,227)
    raw[240:240+len(sid)]=sid.encode()
    return bytes(raw)


def fixture_receipts(root,p,s):
    for j in s["sourceJobs"]:
        path=root/("regional-source-receipt-"+j["id"])/"receipt.json"
        data=fixture_laz(j["id"])
        v=pool.receipt(p,s,j,"downloaded",o.digest(data),len(data))
        o.lc.write_json(path,v)


class SourcePoolTests(unittest.TestCase):
    def test_single_sheet_stage_and_verified_worker_transfer(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); p=pilot(root); s=d.schedule(p,4,shared=True)
            j=s["sourceJobs"][0];sid=j["id"];calls=[]
            def downloader(sheet,path):
                calls.append(sheet["id"])
                if path.exists():return "cached"
                path.write_bytes(fixture_laz(sid))
                return "downloaded"
            original=o.stage_sources
            with patch.object(o,"stage_sources",side_effect=lambda b,c:original(b,c,download=downloader)):
                v=pool.stage_sheet(p,s,sid,root/"cache",root/"src")
                v2=pool.stage_sheet(p,s,sid,root/"cache",root/"src2")
            self.assertEqual(v["sha256"],v2["sha256"])
            self.assertEqual(v2["status"],"cached")
            fresh=[b for b in p["batches"] if sid in {x["id"] for x in b["sourcePlan"]["sources"]}]
            # Multiple dependent batches use a single shared source transfer.
            pending=[{"sourcePlan":{"sources":[j["sheet"]]}} for _ in fresh]
            transfers=[]
            def fetch(sid,dest):
                transfers.append(sid)
                for f in (root/"src").iterdir():shutil.copyfile(f,dest/f.name)
            ready,err=pool.stage_for_worker(pending,root/"worker",{sid:v},fetch)
            self.assertFalse(err);self.assertEqual(ready[sid]["status"],"shared-artifact")
            ready,err=pool.stage_for_worker(pending,root/"worker",{sid:v},fetch)
            self.assertFalse(err);self.assertEqual(ready[sid]["status"],"shared-cached")
            self.assertEqual(transfers,[sid])
            (root/"worker"/v["filename"]).write_bytes(b"corrupt")
            (root/"src"/v["filename"]).write_bytes(b"corrupt")
            ready,err=pool.stage_for_worker(pending,root/"worker",{sid:v},fetch)
            self.assertIn(sid,err);self.assertEqual(ready,{})

    def test_reuse_prior_certified_sheet_across_pr_caches(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);p=pilot(root);s=d.schedule(p,4,shared=True);j=s["sourceJobs"][0]
            sid=j["id"];raw=fixture_laz(sid)
            old=pool.receipt({"revision":"a"*64},{"revision":"b"*64},j,"downloaded",o.digest(raw),len(raw))
            calls=[]
            def fetch_receipt(_sid,dest):
                self.assertEqual(_sid,sid)
                o.lc.write_json(dest/"receipt.json",old)
                return True
            def fetch_raw(_sid,dest):
                calls.append(_sid)
                o.lc.write_json(dest/"receipt.json",old)
                (dest/old["filename"]).write_bytes(raw)
                return True
            with patch.object(o,"stage_sources") as download:
                v=pool.stage_sheet(p,s,sid,root/"cache",root/"out",fetch_receipt,fetch_raw)
                self.assertEqual(v["status"],"prior-artifact")
                self.assertEqual(v["planRevision"],p["revision"])
                self.assertEqual(v["sha256"],old["sha256"])
                self.assertEqual(pool.validate_receipt(p,s,j,v),v)
                cached=pool.stage_sheet(p,s,sid,root/"cache",root/"out2",fetch_receipt,fetch_raw)
                self.assertEqual(cached["status"],"cached")
                download.assert_not_called()
                self.assertEqual(calls,[sid])

    def test_expired_prior_artifact_requires_certified_digest_and_rejects_corruption(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);p=pilot(root);s=d.schedule(p,4,shared=True);j=s["sourceJobs"][0]
            sid=j["id"];raw=fixture_laz(sid);old=pool.receipt({"revision":"a"*64},{"revision":"b"*64},j,"downloaded",o.digest(raw),len(raw))
            def fetch_receipt(_sid,dest):
                o.lc.write_json(dest/"receipt.json",old)
                return True
            def download(sheet,path):path.write_bytes(raw);return "downloaded"
            original=o.stage_sources
            with patch.object(o,"stage_sources",side_effect=lambda b,c:original(b,c,download=download)):
                v=pool.stage_sheet(p,s,sid,root/"cold",root/"out",fetch_receipt,lambda *_:False)
                self.assertEqual(v["status"],"downloaded")
                wrong=old.copy();wrong["sha256"]="f"*64
                def wrong_receipt(_sid,dest):o.lc.write_json(dest/"receipt.json",wrong);return True
                with self.assertRaisesRegex(ValueError,"prior certified snapshot"):
                    pool.stage_sheet(p,s,sid,root/"cold2",root/"bad",wrong_receipt,lambda *_:False)
            def corrupt_raw(_sid,dest):
                o.lc.write_json(dest/"receipt.json",old)
                (dest/old["filename"]).write_bytes(b"corrupt")
                return True
            with patch.object(o,"stage_sources") as download:
                with self.assertRaisesRegex(ValueError,"Prior raw artifact bytes"):
                    pool.stage_sheet(p,s,sid,root/"cold3",root/"bad2",fetch_receipt,corrupt_raw)
                download.assert_not_called()

    def test_assembly_rejects_receipts_inconsistent_with_worker_packages(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);p=pilot(root);s=d.schedule(p,4,shared=True)
            ar=root/"artifacts";artifacts(ar,p,s);r=root/"receipts";fixture_receipts(r,p,s)
            with self.assertRaisesRegex(ValueError,"authoritative sheet"):
                d.validate_workers(p,s,ar,r)
            # Matching package digests, validated against the source authority.
            for j in s["sourceJobs"]:
                path=r/("regional-source-receipt-"+j["id"])/"receipt.json"
                data=json.loads(path.read_text());data["sha256"]="c"*64;o.lc.write_json(path,data)
            self.assertEqual(len(d.validate_workers(p,s,ar,r)[1]),4)
            path.unlink()
            with self.assertRaises(ValueError):d.validate_workers(p,s,ar,r)

    def test_weighted_plan_and_cached_worker_do_not_download(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);p=pilot(root);s=d.schedule(p,4,shared=True)
            self.assertEqual(len(s["sourceJobs"]),s["uniqueSourceSheets"])
            r=root/"receipts";fixture_receipts(r,p,s)
            shard,batches=d.selected_batches(p,s,s["shards"][0]["id"])
            for j in s["sourceJobs"]:
                path=r/("regional-source-receipt-"+j["id"])/"receipt.json"
                data=json.loads(path.read_text());data["sha256"]="c"*64;o.lc.write_json(path,data)
            for b in batches:fixture_package(o.package_path(root/"state",b),b)
            with patch.object(o,"stage_sources") as old,patch.object(pool,"stage_for_worker") as shared:
                result=d.run_worker(p,s,shard["id"],root/"state",root/"cache","unused",root/"out",
                                    source_receipts=r,fetch=lambda *_:self.fail("unexpected transfer"))
                self.assertTrue(result["passed"]);self.assertEqual(result["sources"],{})
                old.assert_not_called();shared.assert_not_called()
            weight={o.grid.tile_id(*batches[0]["indices"][0]):5000}
            weighted=d.schedule(p,2,weight,True)
            self.assertEqual(weighted,d.validate_schedule(p,weighted))
            self.assertGreater(max(x["estimatedWork"] for x in weighted["shards"]),5000)
