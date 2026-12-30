"""Resumable, bounded regional build coordinator. Never writes game production assets."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import logging
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
import uuid

import config
import lidar_catalog as lc
import regional_lidar_retry as lidar_retry
import world_grid as grid
from regional_batch import select_region
from regional_compose import compose
from regional_world import GRID, VERTICAL, LAYERS, digest, encoded, read, require

SPEC = grid.ROOT / "architecture/regional-targets.json"
RECIPE_FILES = (
    "architecture/world-grid.json",
    "pipeline/config.py", "pipeline/world_grid.py", "pipeline/lidar_catalog.py",
    "pipeline/regional_area.py", "pipeline/regional_urban.py", "pipeline/regional_wfs.py",
    "pipeline/regional_props.py", "pipeline/regional_props_mesh.py", "pipeline/regional_props_spatial.py",
    "pipeline/regional_props_pedestrian.py", "pipeline/regional_props_navigation.py",
    "pipeline/regional_world.py", "pipeline/regional_seams.py",
)
STAGES = ("area", "urban", "props", "world")
HASH = re.compile(r"[a-f0-9]{64}")
NAME = re.compile(r"[a-z][a-z0-9-]{0,63}")


def now():
    return datetime.now(timezone.utc).isoformat()


def fingerprint(value):
    return digest(encoded(value))


def file_hash(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def recipe():
    paths = [grid.ROOT / p for p in RECIPE_FILES]
    paths += sorted((grid.ROOT / "pipeline/reference").glob("*.json"))
    return {p.relative_to(grid.ROOT).as_posix(): file_hash(p) for p in paths}


def rectangle(x,y,w,h):
    return {(i,j) for i in range(x,x+w) for j in range(y,y+h)}


def partition(pending, limit):
    """Deterministic small rectangles, never overlap or silently drop singleton tiles.

    A singleton cannot pass the present regional exporters' internal seam
    contract. Mark it blocked instead of silently generating invalid packages.
    """
    pending = set(pending)
    require(2 <= limit <= 4, "maxBatchSide must be 2..4")
    result, blocked = [], []
    while pending:
        x,y = min(pending,key=lambda q:(q[1],q[0]))
        options=[]
        for w in range(1,limit+1):
            for h in range(1,limit+1):
                if w*h >= 2:
                    group=rectangle(x,y,w,h)
                    if group <= pending:
                        # Prefer larger batches, then breadth; avoid creating isolated leftover cells.
                        rest = pending-group
                        isolated = sum(not any((i+dx,j+dy) in rest for dx,dy in ((1,0),(-1,0),(0,1),(0,-1))) for i,j in rest)
                        options.append((-isolated,w*h,w,h,group))
        if not options:
            blocked.append([x,y]);pending.remove((x,y));continue
        _,_,w,h,group=max(options,key=lambda v:v[:4])
        # A stable, shell/path-safe name derived solely from the grid rectangle.
        identifier=f"tile-x{'m' if x<0 else 'p'}{abs(x)}-y{'m' if y<0 else 'p'}{abs(y)}-{w}x{h}"
        result.append((identifier,sorted(group)));pending-=group
    return result,blocked


def make_plan(catalog, target, source_epoch, spec=SPEC, recipe_hashes=None, region_selector=select_region,
              refresh=()):
    data=read(Path(spec))
    require(data.get("schemaVersion")==1 and data.get("gridCrs")==GRID["crs"],"Incompatible target specification")
    item=data["targets"][target]
    x,y=item["minIndex"]; ex,ey=item["maxIndexExclusive"]
    require(all(type(v) is int for v in (x,y,ex,ey)) and 0<(ex-x)*(ey-y)<=10000 and ex>x and ey>y,
            "Invalid target rectangle")
    envelope=rectangle(x,y,ex-x,ey-y)
    raw=item.get("indices")
    if raw is None:
        wanted=envelope
    else:
        require(isinstance(raw,list) and all(isinstance(i,list) and len(i)==2 and
                all(type(v) is int for v in i) for i in raw),"Invalid explicit target indices")
        wanted=set(map(tuple,raw))
        require(wanted and len(wanted)==len(raw) and wanted<=envelope,"Invalid target coverage")
    occupied=set(); batches=[]
    require(isinstance(source_epoch,str) and bool(source_epoch.strip()),"Specify a source snapshot epoch")
    recipe_hashes=recipe() if recipe_hashes is None else recipe_hashes
    seed=item.get("frozenSeed",{})
    included=[(name,region_selector(name)["indices"]) for name in item["includeRegions"]]
    # Preserve generated rectangles from a certified earlier target without
    # turning them into manually registered regional reconstruction presets.
    included.extend((name,indices) for name,indices in item.get("includeBatches",{}).items())
    require(len({name for name,_ in included})==len(included),"Repeated included batch")
    for name,raw_cells in included:
        require(isinstance(raw_cells,list) and all(isinstance(i,list) and len(i)==2 and
                all(type(v) is int for v in i) for i in raw_cells),"Invalid included indices")
        cells=set(map(tuple,raw_cells))
        require((1 if name in seed.get("regions", {}) else 2)<=len(cells)<=16 and len(cells)==len(raw_cells),"Invalid included batch size")
        xs,ys=zip(*cells)
        require(cells==rectangle(min(xs),min(ys),max(xs)-min(xs)+1,max(ys)-min(ys)+1),
                "Included batch is not rectangular")
        require(not occupied&cells,"Included regions overlap")
        occupied |= cells
        batches.append((name,sorted(cells),seed.get("regions",{}).get(name)))
    require(set(seed.get("regions",{}))<={name for name,_,_ in batches},"Unknown frozen seed region")
    strict_seed=item.get("requireFrozenSeed",False)
    require(type(strict_seed) is bool,"Invalid seed policy")
    if strict_seed:
        require(set(seed.get("regions",{}))=={name for name,_,_ in batches}
                and isinstance(seed.get("combinedRevision"),str) and HASH.fullmatch(seed["combinedRevision"])
                and all(isinstance(frozen,str) and HASH.fullmatch(frozen) for _,_,frozen in batches),
                "Required seed must pin every included package")
    if raw is not None:
        # A sparse target must not silently leave a previously certified
        # included core punched out inside its declared bounding envelope.
        require((occupied&envelope)<=wanted,"Explicit target omits an included core")
        seen={min(wanted)}; frontier=list(seen)
        while frontier:
            ix,iy=frontier.pop()
            for dx,dy in ((1,0),(-1,0),(0,1),(0,-1)):
                cell=(ix+dx,iy+dy)
                if cell in wanted and cell not in seen: seen.add(cell);frontier.append(cell)
        require(seen==wanted,"Explicit target is not edge-connected")
    pending=wanted-occupied
    # Explicit fresh rectangles allow a targeted shared-context rebuild after
    # a cross-batch seam conflict without repartitioning unaffected packages.
    if "freshBatches" in item:
        additions=[]; specified=set(); blocked=[]
        limit=item["maxBatchSide"]
        require(type(limit) is int and 2<=limit<=4,"maxBatchSide must be 2..4")
        for fresh_cells in item["freshBatches"]:
            require(isinstance(fresh_cells,list) and all(isinstance(i,list) and len(i)==2 and
                    all(type(v) is int for v in i) for i in fresh_cells),"Invalid fresh rectangle")
            cells=set(map(tuple,fresh_cells))
            minimum = 1 if strict_seed and "boundaryRecords" in item and raw is not None else 2
            require(minimum<=len(cells)<=limit*limit and len(fresh_cells)==len(cells)
                    and cells<=pending and not cells&specified,"Invalid fresh rectangle coverage")
            xs,ys=zip(*cells)
            x0,y0=min(xs),min(ys); w,h=max(xs)-x0+1,max(ys)-y0+1
            require(w<=limit and h<=limit and cells==rectangle(x0,y0,w,h),"Fresh batch must be rectangular")
            name=f"tile-x{'m' if x0<0 else 'p'}{abs(x0)}-y{'m' if y0<0 else 'p'}{abs(y0)}-{w}x{h}"
            additions.append((name,sorted(cells)));specified|=cells
        require(specified==pending,"Explicit fresh rectangles must cover every pending cell")
        additions.sort(key=lambda b:(b[1][0][1],b[1][0][0]))
    else:
        additions,blocked=partition(pending,item["maxBatchSide"])
    batches.extend((name,indices,None) for name,indices in additions)
    recovery=item.get("recoveryPackages",{})
    require(set(recovery)<={name for name,_ in additions},"Unknown recovery package")
    require(all(isinstance(v,dict) and set(v)=={"fingerprint","revision"}
                and all(isinstance(h,str) and HASH.fullmatch(h) for h in v.values())
                for v in recovery.values()),"Invalid recovery pins")
    require(set(refresh)<={name for name,_,_ in batches},"Unknown refresh batch")
    entries=[]
    for name,indices,frozen in batches:
        require(NAME.fullmatch(name),"Invalid batch name")
        source=lc.source_plan(catalog,indices=indices)
        # An explicit refresh is restricted to named batches by choosing a new epoch for them.
        epoch=source_epoch if not refresh or name in refresh else "lidar2024-wfs-pilot-v1"
        params={"id":name,"indices":[list(i) for i in indices],"sources":source["sources"],
                "grid":GRID,"epoch":epoch,"recipe":recipe_hashes,"rooferVersion":"1.0.0"}
        if not frozen and "boundaryRecords" in item:
            owners = {grid.tile_id(*i) for i in indices}
            params["boundaryRecords"] = {k: v for k, v in item["boundaryRecords"].items()
                                          if v["properties"]["owner"] in owners}
        if frozen and name not in refresh:
            params["seedRevision"]=frozen
        if name in recovery and name not in refresh:
            params["recovery"]=recovery[name]
        entries.append({"id":name,"indices":[list(i) for i in indices],"sourcePlan":source,
                        "params":params,"fingerprint":fingerprint(params),
                        "blocked":any(t["status"]!="sources-planned" for t in source["tiles"])})
    result={"kind":"regional-build-plan","schemaVersion":1,"grid":GRID,"target":target,
            "targetBounds":grid.tile_bounds(x,y)[:2]+grid.tile_bounds(ex-1,ey-1)[2:],
            "targetTiles":len(wanted),"targetAreaM2":len(wanted)*grid.SIZE**2,
            "includedTiles":len(wanted&occupied),"newTiles":len(wanted-occupied),
            "blockedSingletons":blocked,"batches":entries,"seedCombinedRevision":seed.get("combinedRevision")}
    if strict_seed:
        result["requireFrozenSeed"]=True
    if raw is not None:
        result["targetIndices"]=[list(i) for i in sorted(wanted)]
    result["revision"]=fingerprint(result)
    return result


def validate_plan(plan):
    require(plan.get("kind")=="regional-build-plan" and plan.get("schemaVersion")==1
            and plan.get("grid")==GRID and plan.get("revision")==fingerprint({k:v for k,v in plan.items() if k!="revision"}),
            "Invalid build plan revision")
    seen=set(); names=set()
    for b in plan["batches"]:
        require(NAME.fullmatch(b["id"]) and b["id"] not in names and b["fingerprint"]==fingerprint(b["params"]),
                "Invalid batch identity")
        names.add(b["id"])
        source=b["sourcePlan"]; cells={tuple(i) for i in b["indices"]}
        singleton = plan.get("requireFrozenSeed") and ("seedRevision" in b["params"] or "boundaryRecords" in b["params"])
        require(len(cells)>=(1 if singleton else 2) and not cells&seen and b["params"]["id"]==b["id"] and b["params"]["indices"]==b["indices"]
                and b["params"]["sources"]==source["sources"]
                and {tuple(t["index"]) for t in source["tiles"]}==cells, "Invalid batch coverage")
        seen |= cells
    if "targetIndices" in plan:
        wanted=set(map(tuple,plan["targetIndices"]))
        blocked=set(map(tuple,plan["blockedSingletons"]))
        require(len(wanted)==len(plan["targetIndices"])==plan["targetTiles"] and
                len(wanted)*grid.SIZE**2==plan["targetAreaM2"] and
                not blocked&seen and wanted<=seen|blocked,"Invalid explicit target plan coverage")
    return plan


def files_manifest(root):
    """Full output inventory; no timestamp-only completion flags."""
    return [{"path":p.relative_to(root).as_posix(),"bytes":p.stat().st_size,"sha256":file_hash(p)}
            for p in sorted(root.rglob("*")) if p.is_file()]


def check_descriptor(root,entry,folder,ext):
    sha=entry.get("sha256")
    require(isinstance(sha,str) and HASH.fullmatch(sha) and entry.get("path")==f"{folder}/{sha}.{ext}",
            "Invalid content-addressed descriptor")
    p=root/entry["path"]
    require(p.is_file() and p.stat().st_size==entry["bytes"] and file_hash(p)==sha,"Corrupt/missing package asset")
    return p


def descriptors(catalog):
    for tile in catalog["tiles"]:
        require(set(tile["assets"])==set(LAYERS) and set(tile["metadata"])=={"area","urban","props"},"Missing layers")
        for entry in tile["assets"].values(): yield entry,"assets","glb"
        for entry in tile["metadata"].values(): yield entry,"metadata","json"
    require(set(catalog["reports"])=={"area","urban","props"} and "footprints" in catalog,"Missing validation evidence")
    for entry in catalog["reports"].values(): yield entry,"metadata","json"
    for key in ("footprints","review"):
        if key in catalog: yield catalog[key],"metadata","json"


def validate_package(root,batch,expected_revision=None):
    c=read(root/"world.json")
    require(c.get("kind")=="regional-world" and c.get("schemaVersion")==1 and c.get("grid")==GRID
            and c.get("verticalReference")==VERTICAL and "regions" not in c
            and c["revision"]==fingerprint({k:v for k,v in c.items() if k!="revision"}),"Invalid package catalog")
    if expected_revision: require(c["revision"]==expected_revision,"Frozen seed revision differs")
    expected={grid.tile_id(*i) for i in batch["indices"]}
    require({t["id"] for t in c["tiles"]}==expected and len(c["tiles"])==len(expected),"Package tiles differ from plan")
    for entry,folder,ext in descriptors(c): check_descriptor(root,entry,folder,ext)
    for key,entry in c["reports"].items():
        r=read(root/entry["path"])
        require({t["id"] for t in r["sectors"]}==expected,"Report sectors differ")
        require(((len(expected)==1 or r["seams"]) and all(s["passed"] for s in r["seams"])) if key=="area" else r["passed"] is True,
                "Package validation did not pass")
    return c


def package_path(state,b): return state/"packages"/b["id"]/b["fingerprint"]


def install_receipt(root,b,c,origin,source_hashes=None):
    lc.write_json(root/"receipt.json",{"fingerprint":b["fingerprint"],"revision":c["revision"],
                                      "origin":origin,"sourceHashes":source_hashes or {}})


def cached_package(state,b):
    root=package_path(state,b)
    if not root.exists(): return None
    receipt=read(root/"receipt.json")
    require(receipt["fingerprint"]==b["fingerprint"],"Package fingerprint mismatch")
    if receipt["origin"]=="frozen-seed":
        require(receipt["revision"]==b["params"].get("seedRevision"),"Unrecognized frozen seed")
    if b["params"].get("recovery"):
        pin=b["params"]["recovery"]
        require(receipt["origin"]=="certified-recovery" and receipt["revision"]==pin["revision"]
                and receipt.get("recoveredFingerprint")==pin["fingerprint"],"Unrecognized recovery seed")
    return validate_package(root,b,receipt["revision"])


def quarantine(path):
    if path.exists():
        dst=path.with_name(path.name+".invalid-"+uuid.uuid4().hex[:12])
        path.rename(dst)
        return dst


@contextmanager
def lock(root):
    root.mkdir(parents=True,exist_ok=True)
    with (root/".lock").open("a") as f:
        fcntl.flock(f,fcntl.LOCK_EX)
        try: yield
        finally: fcntl.flock(f,fcntl.LOCK_UN)


def seed(plan,state,combined):
    """Extract exact, revision-pinned source packages, not the re-composed tile descriptors."""
    combined=Path(combined); c=read(combined/"world.json")
    require(c["revision"]==plan["seedCombinedRevision"]==fingerprint({k:v for k,v in c.items() if k!="revision"}),
            "Seed catalog is not the approved combined revision")
    results={}
    regions={r["id"]:r for r in c["regions"]}
    with lock(state):
        for b in plan["batches"]:
            expected=b["params"].get("seedRevision")
            if not expected: continue
            target=package_path(state,b)
            try:
                existing=cached_package(state,b)
                if existing is not None:
                    if plan.get("requireFrozenSeed") and existing["revision"]!=expected:
                        quarantine(target)
                    else:
                        results[b["id"]]="already-seeded" if existing["revision"]==expected else "existing-validated-build"
                        continue
            except (ValueError,OSError,KeyError,TypeError):
                quarantine(target)
            r=regions[b["id"]]
            require(r["revision"]==expected,"Unexpected region revision")
            source=read(check_descriptor(combined,r["sourceCatalog"],"metadata","json"))
            target.parent.mkdir(parents=True,exist_ok=True)
            with tempfile.TemporaryDirectory(prefix=".seed-",dir=target.parent) as tmp:
                dest=Path(tmp)/"package";dest.mkdir()
                (dest/"world.json").write_bytes(encoded(source))
                for entry,folder,ext in descriptors(source):
                    src=check_descriptor(combined,entry,folder,ext)
                    out=dest/entry["path"];out.parent.mkdir(exist_ok=True)
                    shutil.copyfile(src,out)
                exact=validate_package(dest,b,expected)
                install_receipt(dest,b,exact,"frozen-seed")
                dest.rename(target)
            results[b["id"]]="seeded"
    return results


def recover(plan,state,packages):
    """Import pinned, individually certified packages from an interrupted run.

    A recipe change normally invalidates cache fingerprints. An explicitly
    pinned prior result is immutable evidence, not a claim it was rebuilt
    using the new recipe. Verify all source files and record its provenance.
    """
    packages=Path(packages); results={}
    with lock(state):
        for b in plan["batches"]:
            pin=b["params"].get("recovery")
            if not pin: continue
            target=package_path(state,b)
            try:
                existing=cached_package(state,b)
                if existing is not None:
                    results[b["id"]]="already-recovered";continue
            except (ValueError,OSError,KeyError,TypeError):
                quarantine(target)
            require(HASH.fullmatch(pin["fingerprint"]) and HASH.fullmatch(pin["revision"]),
                    "Invalid recovery pin")
            src=packages/b["id"]/pin["fingerprint"]
            receipt=read(src/"receipt.json")
            require(receipt["origin"]=="built" and receipt["fingerprint"]==pin["fingerprint"]
                    and receipt["revision"]==pin["revision"],"Recovery receipt does not match the approved build")
            c=validate_package(src,b,pin["revision"])
            target.parent.mkdir(parents=True,exist_ok=True)
            with tempfile.TemporaryDirectory(prefix=".recover-",dir=target.parent) as tmp:
                dest=Path(tmp)/"package";dest.mkdir()
                (dest/"world.json").write_bytes(encoded(c))
                for entry,folder,ext in descriptors(c):
                    inp=check_descriptor(src,entry,folder,ext)
                    out=dest/entry["path"];out.parent.mkdir(exist_ok=True)
                    shutil.copyfile(inp,out)
                exact=validate_package(dest,b,pin["revision"])
                install_receipt(dest,b,exact,"certified-recovery",receipt.get("sourceHashes"))
                imported=read(dest/"receipt.json");imported["recoveredFingerprint"]=pin["fingerprint"]
                lc.write_json(dest/"receipt.json",imported)
                dest.rename(target)
            results[b["id"]]="recovered"
    return results


def stage_sources(batches, cache, download=lc.download, *, delays=()):
    """Resolve each unique sheet under the cache lock, isolating failed dependencies."""
    require(cache.resolve() != config.LIDAR_DIR.resolve(), "Do not stage into production LiDAR directory")
    sources = {}
    for batch in batches:
        for sheet in batch["sourcePlan"]["sources"]:
            sid = sheet["id"]
            require(sid not in sources or sources[sid] == sheet, "Conflicting source identity")
            sources[sid] = sheet
    require(len({s["filename"] for s in sources.values()}) == len(sources), "Conflicting LAZ filenames")

    def transfer(sid):
        sheet = sources[sid]
        path, marker = cache/sheet["filename"], cache/".sources"/(sid+".json")
        signature = fingerprint(sheet)
        if path.exists() and marker.exists():
            try:
                old = read(marker)
            except (ValueError, OSError):
                old = {}
            if old.get("source") != signature or old.get("sha256") != file_hash(path):
                quarantine(path)
        status = download(sheet, path)
        info = {"status": status, "sha256": file_hash(path), "bytes": path.stat().st_size}
        lc.write_json(marker, {**info, "source": signature})
        print(f"LAZ {sid}: {status}", flush=True)
        return info

    with lock(cache):
        return lidar_retry.stage(sources, transfer, delays)


def run_stage(work,name,input_key,command,runner=subprocess.run):
    dest=work/name; marker=work/(name+".json")
    if marker.is_file() and dest.is_dir():
        try:
            previous=read(marker)
            if previous["inputKey"]==input_key and previous["files"]==files_manifest(dest):
                return fingerprint({"inputKey":input_key,"outputKey":previous["outputKey"]}),"reused"
        except (OSError,KeyError,ValueError,TypeError): pass
    quarantine(dest);quarantine(marker)
    log=work/(name+".log");quarantine(log)
    started=time.monotonic()
    print(f"{work.parent.name}: {name} running",flush=True)
    with log.open("w",encoding="utf-8") as stream:
        runner(command,stdout=stream,stderr=subprocess.STDOUT,check=True)
    require(dest.is_dir(),f"{name} failed to produce its output")
    files=files_manifest(dest);require(files,f"{name} emitted no files")
    result={"stage":name,"inputKey":input_key,"files":files,"outputKey":fingerprint(files),
            "seconds":round(time.monotonic()-started,2)}
    lc.write_json(marker,result)
    return fingerprint({"inputKey":input_key,"outputKey":result["outputKey"]}),"built"


def summary(root,c):
    reports={k:read(root/v["path"]) for k,v in c["reports"].items()}
    return {"revision":c["revision"],"tiles":len(c["tiles"]),
            "buildings":sum(t["coverage"]["buildings"] for t in c["tiles"]),
            "props":sum(t["coverage"]["props"] for t in c["tiles"]),
            "candidateFootprints":reports["urban"].get("footprints"),
            "rejectedBuildings":len(reports["urban"].get("rejectedModels",[])),
            "propsReview":reports["props"].get("placedRequiringReview"),
            "assetBytes":sum(a["bytes"] for t in c["tiles"] for a in t["assets"].values())}


def build_batch(b,state,cache,source_hashes,roofer,roofer_jobs):
    target=package_path(state,b)
    work=state/"work"/b["id"]/b["fingerprint"];work.mkdir(parents=True,exist_ok=True)
    progress={"id":b["id"],"fingerprint":b["fingerprint"],"tiles":len(b["indices"]),"state":"building","stages":{}}
    status_file=work/"status.json";lc.write_json(status_file,progress)
    plan=json.loads(json.dumps(b["sourcePlan"]))
    for tile in plan["tiles"]: tile["status"]="inputs-staged"
    for s in plan["sources"]: s["cacheStatus"]="cached"
    plan["cacheDirectory"]=str(cache.resolve())
    lc.write_json(work/"staged.json",plan)
    def cmd(script,*args):return [sys.executable,str(grid.ROOT/"pipeline"/script),*map(str,args)]
    # Hash raw source bytes as well as the recipe and source manifest. The
    # second stage depends on the actual terrain output, etc.
    key=fingerprint({"fingerprint":b["fingerprint"],"sources":source_hashes})
    commands={
        "area":cmd("regional_area.py","--plan",work/"staged.json","--cache-dir",cache,"--out",work/"area","--write-cloud","--require-seams"),
        "urban":cmd("regional_urban.py","--area",work/"area","--out",work/"urban","--roofer",roofer,"--jobs",roofer_jobs,"--require-validation"),
        "props":cmd("regional_props.py","--area",work/"area","--urban",work/"urban","--out",work/"props","--require-validation"),
        "world":cmd("regional_world.py","--area",work/"area","--urban",work/"urban","--props",work/"props","--out",work/"world"),
    }
    if len(b["indices"]) == 1:
        commands["area"].remove("--require-seams")
    if "neighborBuildings" in b["params"]:
        lc.write_json(work/"neighbors.json", b["params"]["neighborBuildings"])
        commands["props"].extend(["--neighbors", str(work/"neighbors.json")])
    if "boundaryRecords" in b["params"]:
        lc.write_json(work/"boundary.json",b["params"]["boundaryRecords"])
        commands["urban"].extend(["--boundary",str(work/"boundary.json")])
    try:
        for name in STAGES:
            progress["currentStage"]=name;lc.write_json(status_file,progress)
            key,action=run_stage(work,name,key,commands[name]);progress["stages"][name]=action
        c=validate_package(work/"world",b)
        target.parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(prefix=".publish-",dir=target.parent) as tmp:
            dest=Path(tmp)/"package";shutil.copytree(work/"world",dest)
            install_receipt(dest,b,c,"built",source_hashes)
            require(not target.exists(),"Target package already exists")
            dest.rename(target)
        progress.update(state="built",quality=summary(target,c))
        print(f"{b['id']}: built {progress['quality']}",flush=True)
    except Exception as e:
        progress.update(state="failed",error=str(e),log=str(work/(progress.get("currentStage","")+".log")))
        print(f"{b['id']}: FAILED {e}",flush=True)
        # Preserve diagnostics and checkpoints; successful unrelated batches continue.
    lc.write_json(status_file,progress)
    return progress


def execute(plan,state,cache,roofer,workers,roofer_jobs,out, *, recover_sources=False):
    validate_plan(plan)
    require(1<=workers<=4 and 1<=roofer_jobs<=4 and workers*roofer_jobs<=8,"Excessive build concurrency")
    state=state.resolve();cache=cache.resolve();out=out.resolve()
    require(not out.exists(),"Use a fresh combined output path")
    with lock(state):
        quarantine(state/"cross-batch-audit.json")
        statuses={};pending=[]
        for b in plan["batches"]:
            try:
                c=cached_package(state,b)
                if c is not None:
                    require(not plan.get("requireFrozenSeed") or not b["params"].get("seedRevision")
                            or c["revision"]==b["params"]["seedRevision"],"Required seed revision differs")
                    root=package_path(state,b)
                    statuses[b["id"]]={"id":b["id"],"state":"reused","origin":read(root/"receipt.json")["origin"],
                                       "fingerprint":b["fingerprint"],"quality":summary(root,c)}
                    continue
            except (ValueError,OSError,KeyError,TypeError) as e:
                print(f"{b['id']}: invalid cached package: {e}",flush=True);quarantine(package_path(state,b))
            if b["params"].get("recovery"):
                raise ValueError(f"Required certified recovery unavailable: {b['id']}; import the prior packages")
            if plan.get("requireFrozenSeed") and b["params"].get("seedRevision"):
                raise ValueError(f"Required immutable seed unavailable: {b['id']}; import the prior artifact before building")
            if b["blocked"]:
                statuses[b["id"]]={"id":b["id"],"state":"blocked","error":"Missing source coverage"}
            else: pending.append(b)
        ready, errors = {}, {}
        if pending and recover_sources:
            ready, errors = stage_sources(pending, cache, lidar_retry.download, delays=lidar_retry.CAMPAIGN_DELAYS)
        elif pending:
            ready, errors = stage_sources(pending, cache)
        with ThreadPoolExecutor(max_workers=workers) as pool:
            fut={}
            for b in pending:
                ids=[s["id"] for s in b["sourcePlan"]["sources"]]
                if any(s in errors for s in ids):
                    statuses[b["id"]]={"id":b["id"],"state":"failed","error":"Source staging failed",
                                       "sources":{s:errors[s] for s in ids if s in errors}}
                    continue
                hashes={s:ready[s]["sha256"] for s in ids}
                future=pool.submit(build_batch,b,state,cache,hashes,roofer,roofer_jobs)
                fut[future]=b
            for f in as_completed(fut):
                b=fut[f]
                try: statuses[b["id"]]=f.result()
                except Exception as e: statuses[b["id"]]={"id":b["id"],"state":"failed","error":str(e)}
        result={"kind":"regional-build-result","planRevision":plan["revision"],"finished":now(),
                "sources":ready,"sourceErrors":errors,"blockedSingletons":plan["blockedSingletons"],
                "batches":[statuses[b["id"]] for b in plan["batches"]],"passed":False}
        ready_to_compose=not plan["blockedSingletons"] and all(s["state"] in ("built","reused") for s in statuses.values())
        if ready_to_compose:
            try:
                city=compose([(b["id"],package_path(state,b)) for b in plan["batches"]],out,state/"cross-batch-audit.json")
                result.update(passed=True,worldRevision=city["revision"],worldTiles=len(city["tiles"]),
                              buildings=sum(t["coverage"]["buildings"] for t in city["tiles"]),
                              props=sum(t["coverage"]["props"] for t in city["tiles"]))
            except Exception as e:
                result["compositionError"]=str(e)
        lc.write_json(state/"result.json",result)
        return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="command",required=True)
    p=sub.add_parser("plan")
    p.add_argument("--target",default="centro-square");p.add_argument("--catalog",type=Path,default=lc.DEFAULT_CATALOG)
    p.add_argument("--spec",type=Path,default=SPEC);p.add_argument("--epoch",default="lidar2024-wfs-pilot-v1")
    p.add_argument("--refresh-batch",action="append",default=[]);p.add_argument("--out",type=Path,required=True)
    p=sub.add_parser("seed");p.add_argument("--plan",type=Path,required=True)
    p.add_argument("--state",type=Path,required=True);p.add_argument("--combined",type=Path,required=True)
    p=sub.add_parser("recover");p.add_argument("--plan",type=Path,required=True)
    p.add_argument("--state",type=Path,required=True);p.add_argument("--packages",type=Path,required=True)
    p=sub.add_parser("run");p.add_argument("--plan",type=Path,required=True)
    p.add_argument("--state",type=Path,required=True);p.add_argument("--cache-dir",type=Path,default=lc.DEFAULT_CACHE)
    p.add_argument("--roofer",default=config.ROOFER_BIN);p.add_argument("--workers",type=int,default=2)
    p.add_argument("--roofer-jobs",type=int,default=1);p.add_argument("--out",type=Path,required=True)
    a=parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    if a.command=="plan":
        plan=make_plan(lc.read_catalog(a.catalog),a.target,a.epoch,a.spec,refresh=a.refresh_batch)
        lc.write_json(a.out,plan)
        print(json.dumps({k:v for k,v in plan.items() if k!="batches"},indent=2))
        for b in plan["batches"]: print(b["id"],len(b["indices"]),"blocked" if b["blocked"] else "planned")
    elif a.command=="seed":
        print(json.dumps(seed(validate_plan(read(a.plan)),a.state.resolve(),a.combined),indent=2))
    elif a.command=="recover":
        print(json.dumps(recover(validate_plan(read(a.plan)),a.state.resolve(),a.packages),indent=2))
    else:
        result=execute(read(a.plan),a.state,a.cache_dir,a.roofer,a.workers,a.roofer_jobs,a.out)
        print(json.dumps(result,indent=2))
        if not result["passed"]: raise SystemExit("Regional build failed or blocked; see result.json and audit")


if __name__=="__main__": main()
