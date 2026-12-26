"""Combine independently validated regional catalogs, certifying shared boundaries.

Adjacent packages may only be published if their emitted geometry and global
owner/reference evidence agree. Conflicts fail closed with an audit report.
"""
import argparse
import json
import math
import re
import shutil
import tempfile
from pathlib import Path

from regional_world import GRID, VERTICAL, LAYERS, digest, encoded, index_of, read, require
from world_grid import tile_bounds


class SeamConflict(ValueError):
    """Independent outputs disagree; rebuild the shared processing context."""


def locate_conflicts(errors, urban, props):
    """Bind IDs in a failed audit to the owning packages before discarding scratch geometry."""
    ids = {key for row in errors for key in row.get("ids", [])}
    owners = {}
    for data, field in ((urban, "ownedBuildings"), (props, "instances")):
        for sid, tile in data.items():
            for record in tile[field]:
                key = record["id"]
                if key in ids:
                    require(key not in owners and record["owner"] == sid, "Ambiguous conflict owner")
                    owners[key] = sid
    for row in errors:
        if row.get("ids"):
            require(set(row["ids"]) <= owners.keys(), "Missing conflict owner")
            row["ownerTiles"] = [owners[k] for k in row["ids"]]


def compose(inputs, out, audit_path=None):
    out = Path(out)
    require(not out.exists(), f"Output already exists: {out}")
    require(len(inputs) >= 2 and len({name for name, _ in inputs}) == len(inputs), "Choose distinct named regions")
    out.parent.mkdir(parents=True, exist_ok=True)
    staged = Path(tempfile.mkdtemp(prefix=".city-", dir=out.parent))
    try:
        for folder in ("assets", "metadata"):
            (staged / folder).mkdir()
        tiles, regions, all_ids, buildings, props = [], [], {}, set(), set()
        reports, urban, prop_meta, evidence = {}, {}, {}, {}

        def transfer(root, entry, folder, ext):
            sha = entry.get("sha256")
            require(isinstance(sha, str) and re.fullmatch(r"[a-f0-9]{64}", sha), "Invalid asset hash")
            path = f"{folder}/{sha}.{ext}"
            require(entry.get("path") == path, "Non-content-addressed asset path")
            data = (root / path).read_bytes()
            require(len(data) == entry.get("bytes") and digest(data) == sha, f"Corrupt source asset: {path}")
            dst = staged / path
            if not dst.exists():
                dst.write_bytes(data)
            return data

        for name, root in sorted(inputs):
            require(re.fullmatch(r"[a-z][a-z0-9-]{0,63}", name), f"Invalid region name: {name}")
            root = Path(root)
            c = read(root / "world.json")
            revision = c.get("revision")
            body = {k:v for k,v in c.items() if k != "revision"}
            require(revision == digest(encoded(body)), f"Catalog revision mismatch: {name}")
            require(c.get("kind") == "regional-world" and c.get("schemaVersion") == 1
                    and c.get("grid") == GRID and c.get("verticalReference") == VERTICAL
                    and c.get("axes") == "GLB east, up, -north"
                    and "regions" not in c and c["tiles"], "Incompatible independent regional catalog")
            local = {}
            for t in c["tiles"]:
                identifier = t["id"]
                ix, iy = index_of(identifier)
                bounds = tile_bounds(ix, iy)
                require(t["index"] == [ix, iy] and t["bounds"] == bounds and t["origin"] == bounds[:2] + [0],
                        f"Noncanonical region frame: {identifier}")
                require(identifier not in all_ids, f"Overlapping tile: {identifier}")
                local[identifier] = t
                all_ids[identifier] = name
                ids = set(t["buildingIds"])
                require(len(ids) == len(t["buildingIds"]) and not (ids & buildings), "Duplicate building identity")
                buildings |= ids
                require(set(t["assets"]) == set(LAYERS), "Unexpected render layers")
                for entry in t["assets"].values():
                    transfer(root, entry, "assets", "glb")
                require(set(t["metadata"]) == {"area","urban","props"}, "Missing sector metadata")
                for key, entry in t["metadata"].items():
                    meta = json.loads(transfer(root, entry, "metadata", "json"))
                    require(meta["id"] == identifier and meta["grid"] == GRID
                            and meta["bounds"] == bounds and meta["origin"] == t["origin"]
                            and meta["verticalReference"] == VERTICAL, f"Invalid {key} frame")
                    if key == "urban":
                        urban[identifier] = meta
                        require({b["id"] for b in meta["ownedBuildings"] if b["status"]=="mesh"}==ids,
                                "Building metadata differs from catalog")
                    if key == "props":
                        prop_meta[identifier] = meta
                        pids = {p["id"] for p in meta["instances"]}
                        require(len(pids) == len(meta["instances"]) and not (pids & props),
                                "Duplicate prop identity")
                        props |= pids
                tiles.append(t)  # unchanged canonical positions and content-addressed descriptors
            for t in local.values():
                for dep in t["buildingDependencies"]:
                    require(dep["tile"] in local and set(dep["ids"]) <= set(local[dep["tile"]]["buildingIds"]),
                            "Invalid internal building dependency")
            require(set(c["reports"]) == {"area","urban","props"}, "Missing source validation reports")
            for key, entry in c["reports"].items():
                report = json.loads(transfer(root, entry, "metadata", "json"))
                require({s["id"] for s in report["sectors"]} == set(local), "Mismatched source report sectors")
                if key == "area":
                    require((len(local)==1 or report["seams"]) and all(s["passed"] for s in report["seams"]), "Unvalidated area")
                else:
                    require(report["passed"] is True, f"Unvalidated {key}")
                reports[f"{name}/{key}"] = entry
            region = {"id": name, "revision": revision, "tileIds": sorted(local),
                      "bounds": [min(t["bounds"][0] for t in local.values()), min(t["bounds"][1] for t in local.values()),
                                 max(t["bounds"][2] for t in local.values()), max(t["bounds"][3] for t in local.values())],
                      "reports": c["reports"]}
            if "footprints" in c:
                evidence[name] = json.loads(transfer(root,c["footprints"],"metadata","json"))
                region["footprints"] = c["footprints"]
            if "review" in c:
                transfer(root, c["review"], "metadata", "json")
                region["review"] = c["review"]
            # Archive original catalog verbatim in canonical form.
            original = encoded(c)
            sha = digest(original)
            path = f"metadata/{sha}.json"
            (staged / path).write_bytes(original)
            region["sourceCatalog"] = {"path": path, "bytes": len(original), "sha256": sha}
            regions.append(region)

        adjacent = False
        for identifier, name in all_ids.items():
            ix, iy = index_of(identifier)
            for dx in (-1,0,1):
                for dy in (-1,0,1):
                    other=all_ids.get(f"x{ix+dx}_y{iy+dy}")
                    adjacent |= other is not None and other!=name
        seam_entry = None
        singles = {r["tileIds"][0] for r in regions if len(r["tileIds"]) == 1}
        require(adjacent or not singles, "Isolated singleton")
        if adjacent:
            require(set(evidence)=={name for name,_ in inputs},
                    "Adjacent independent batches require full footprint evidence")
            from regional_seams import audit_geometry,reconcile
            edges,corners=audit_geometry(staged,tiles,all_ids)
            checked = {sid for e in edges if e["surface"] == "terrain" and e["passed"] for sid in e["tiles"]}
            require(singles <= checked, "Missing singleton boundary audit")
            ownership=reconcile(tiles,all_ids,urban,prop_meta,evidence)
            result={"schemaVersion":1,"kind":"cross-batch-validation","edges":edges,
                    "corners":corners,"ownership":ownership,
                    "passed":all(s["passed"] for s in edges+corners) and ownership["passed"]}
            if ownership["errors"]:
                locate_conflicts(ownership["errors"], urban, prop_meta)
            data=encoded(result)
            if audit_path:
                audit_path=Path(audit_path)
                audit_path.parent.mkdir(parents=True,exist_ok=True)
                audit_path.write_bytes(data)
            if not result["passed"]:
                raise SeamConflict("Cross-batch seam/ownership conflict; inspect audit and rebuild shared context")
            sha=digest(data); path=f"metadata/{sha}.json"
            (staged/path).write_bytes(data)
            seam_entry={"path":path,"bytes":len(data),"sha256":sha}
        else:
            for t in tiles:
                for ref in t["missingBuildingReferences"]:
                    require(ref["owner"] not in all_ids or all_ids[ref["owner"]]==all_ids[t["id"]],
                            "Cross-batch building reference requires ownership reconciliation")

        distances = []
        for i, a in enumerate(regions):
            for b in regions[i+1:]:
                ax, ay = [(a["bounds"][j]+a["bounds"][j+2])/2 for j in (0,1)]
                bx, by = [(b["bounds"][j]+b["bounds"][j+2])/2 for j in (0,1)]
                distances.append({"regions":[a["id"],b["id"]], "centerDistanceM":math.hypot(ax-bx, ay-by),
                                  "centersXY":[[ax,ay],[bx,by]],
                                  "midpointXY":[(ax+bx)/2,(ay+by)/2]})
        catalog = {"kind":"regional-world","schemaVersion":1,"grid":GRID,"verticalReference":VERTICAL,
                   "axes":"GLB east, up, -north","tiles":sorted(tiles,key=lambda t:t["id"]),
                   "regions":regions,"regionDistances":distances,"reports":reports}
        if seam_entry: catalog["crossBatchValidation"] = seam_entry
        if any("pedestrianNavigation" in p for p in prop_meta.values()):
            from regional_pedestrian_network import build
            network = build(staged, tiles, all_ids, prop_meta, evidence)
            data = encoded(network)
            sha = digest(data)
            path = f"metadata/{sha}.json"
            (staged/path).write_bytes(data)
            catalog["pedestrianNetwork"] = {"path": path, "bytes": len(data), "sha256": sha}
        catalog["revision"] = digest(encoded(catalog))
        (staged / "world.json").write_bytes(encoded(catalog))
        require(not out.exists(), f"Output already exists: {out}")
        staged.rename(out)
        return catalog
    except BaseException:
        shutil.rmtree(staged, ignore_errors=True)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region", nargs=2, action="append", required=True, metavar=("NAME","PACKAGE"))
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--audit", type=Path, help="Write the seam audit even when composition is rejected")
    args = parser.parse_args()
    result = compose(args.region, args.out,args.audit)
    print(json.dumps({"revision":result["revision"], "regions":result["regions"],
                      "distances":result["regionDistances"], "tiles":len(result["tiles"])},indent=2))


if __name__ == "__main__":
    main()
