"""Pack and restore exact, revision-pinned regional catalogs without GIS dependencies."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile
import zipfile

from regional_world import encoded, digest, read, require, GRID, VERTICAL

CONTENT = re.compile(r"(?:assets/[a-f0-9]{64}\.glb|metadata/[a-f0-9]{64}\.json)")
HASH = re.compile(r"[a-f0-9]{64}")


def hash_file(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify_world(root, expected):
    root = Path(root)
    inventory = {}
    def record(entry):
        name, sha, size = entry["path"], entry["sha256"], entry["bytes"]
        require(CONTENT.fullmatch(name) and HASH.fullmatch(sha) and name.split("/")[1].split(".")[0]==sha
                and type(size) is int and size>0, "Invalid descriptor")
        if name in inventory:
            require(inventory[name]==entry, "Conflicting descriptor")
        else:
            file=root/name
            require(file.is_file() and not file.is_symlink() and file.stat().st_size==size
                    and hash_file(file)==sha, f"Missing/corrupt: {name}")
            inventory[name]=entry
        return root/name
    def catalog(c, revision):
        require(c["kind"]=="regional-world" and c["grid"]==GRID and c["verticalReference"]==VERTICAL
                and c["schemaVersion"]==1 and c["revision"]==revision
                and digest(encoded({k:v for k,v in c.items() if k!="revision"}))==revision, "Catalog revision differs")
        for t in c["tiles"]:
            require(set(t["assets"])=={"terrain","streets","buildings","props"}
                    and set(t["metadata"])=={"area","urban","props"}, "Incomplete layers")
            for entry in list(t["assets"].values())+list(t["metadata"].values()): record(entry)
        for entry in c["reports"].values(): record(entry)
        for key in ("footprints","review","crossBatchValidation","pedestrianNetwork"):
            if key in c: record(c[key])
    c=read(root/"world.json")
    require((root/"world.json").read_bytes()==encoded(c), "Noncanonical world catalog")
    catalog(c, expected)
    require(c.get("regions"), "Expected combined world catalog")
    combined={t["id"]:t for t in c["tiles"]}
    seen=set()
    for r in c["regions"]:
        original=read(record(r["sourceCatalog"]))
        catalog(original,r["revision"])
        require("regions" not in original,"Nested source catalog")
        ids={t["id"] for t in original["tiles"]}
        require(ids==set(r["tileIds"]) and not seen&ids, "Region tile membership differs")
        seen |= ids
        for t in original["tiles"]:
            require(all(t[key]==combined[t["id"]][key] for key in ("index","bounds","origin","assets","metadata","buildingIds","coverage")),
                    "Source and combined geometry differ")
        require(r["reports"]==original["reports"], "Source reports differ")
        for key in ("footprints","review"):
            if key in r: require(r[key]==original[key], "Source evidence differs")
        for key,entry in original["reports"].items():
            report=read(record(entry))
            require({t["id"] for t in report["sectors"]}==ids, "Source report sectors differ")
            require((len(ids)==1 or bool(report["seams"])) and all(s["passed"] for s in report["seams"])
                    if key=="area" else report["passed"] is True, "Source validation failed")
    require(seen==set(combined), "Incomplete source coverage")
    singles = {r["tileIds"][0] for r in c["regions"] if len(r["tileIds"]) == 1}
    if singles or "crossBatchValidation" in c:
        audit = read(record(c["crossBatchValidation"]))
        require(audit["passed"] is True, "Cross-batch validation failed")
        if singles:
            checked = {sid for e in audit["edges"] if e["surface"] == "terrain" and e["passed"] for sid in e["tiles"]}
            require(singles <= checked, "Missing singleton boundary audit")
    world=root/"world.json"
    inventory["world.json"]={"path":"world.json","bytes":world.stat().st_size,"sha256":hash_file(world)}
    return [inventory[name] for name in sorted(inventory)]


def pack(root, archive, expected):
    root,archive=Path(root),Path(archive)
    require(not archive.exists(), "Archive already exists")
    files=verify_world(root,expected)
    archive.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=archive.parent) as tmp:
        target=Path(tmp)/"archive.zip"
        with zipfile.ZipFile(target,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=6,allowZip64=True) as z:
            z.writestr("archive-manifest.json",encoded({"schemaVersion":1,"worldRevision":expected,"files":files}))
            for item in files: z.write(root/item["path"],item["path"])
        target.rename(archive)
    return {"revision":expected,"files":len(files),"bytes":archive.stat().st_size,"sha256":hash_file(archive)}


def restore(archive, dest, expected):
    dest=Path(dest)
    require(not dest.exists(), "Restore destination exists")
    dest.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        root=Path(tmp)/"world";root.mkdir()
        with zipfile.ZipFile(archive) as z:
            names=z.namelist()
            require(len(names)==len(set(names)) and "archive-manifest.json" in names,"Unexpected archive members")
            require(z.getinfo("archive-manifest.json").file_size<=32*1024*1024,"Oversize manifest")
            manifest=json.loads(z.read("archive-manifest.json"))
            require(manifest["schemaVersion"]==1 and manifest["worldRevision"]==expected,"Unexpected archive revision")
            files=manifest["files"]
            require(len(files)+1==len(names) and {x["path"] for x in files}|{"archive-manifest.json"}==set(names),
                    "Archive inventory differs")
            for f in files:
                name=f["path"]
                require(name=="world.json" or CONTENT.fullmatch(name),"Unsafe archive path")
                require(z.getinfo(name).file_size==f["bytes"],"Archive entry size differs")
                path=root/name; path.parent.mkdir(exist_ok=True)
                with z.open(name) as src,path.open("xb") as out: shutil.copyfileobj(src,out)
                require(hash_file(path)==f["sha256"],"Archive entry checksum differs")
        require(verify_world(root,expected)==files,"Restored world differs from exact referenced inventory")
        root.rename(dest)
    return {"revision":expected,"files":len(files),"restored":str(dest)}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    p=parser.add_subparsers(dest="command",required=True)
    for name in ("pack","restore"):
        sub=p.add_parser(name)
        sub.add_argument("--world",type=Path,required=True)
        sub.add_argument("--archive",type=Path,required=True)
        sub.add_argument("--revision",required=True)
    a=parser.parse_args()
    require(HASH.fullmatch(a.revision),"Expected explicit approved revision")
    print(json.dumps(pack(a.world,a.archive,a.revision) if a.command=="pack" else
                     restore(a.archive,a.world,a.revision),indent=2))


if __name__=="__main__":
    main()
