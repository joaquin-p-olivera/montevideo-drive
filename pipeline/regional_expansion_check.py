"""Certify expansion coverage, frozen geometry and actual browser resource budgets."""
import argparse
import json
from pathlib import Path
import statistics

from regional_world import read, require
from world_grid import tile_id

BUDGET = 32 * 1024 * 1024


def core_bytes(tile, by_id):
    assets = {(tile["id"], layer): a["bytes"] for layer,a in tile["assets"].items()}
    for dep in tile["buildingDependencies"]:
        assets[(dep["tile"],"buildings")] = by_id[dep["tile"]]["assets"]["buildings"]["bytes"]
    return sum(assets.values())


def metrics(snapshots):
    require(bool(snapshots),"Missing browser snapshots")
    keys=("residentAndReservedBytes","triangles","drawCalls","geometries")
    return {key:{"maximum":max(s[key] for s in snapshots),"median":statistics.median(s[key] for s in snapshots)}
            for key in keys}


def verify(previous,current,plan,result,smoke):
    old={t["id"]:t for t in previous["tiles"]}
    new={t["id"]:t for t in current["tiles"]}
    expected={tile_id(*i) for b in plan["batches"] for i in b["indices"]}
    require(len(new)-len(old)==plan["newTiles"] and len(new)==len(expected) and set(old)<set(new)==expected,
            "Expansion coverage differs from plan")
    require(previous["revision"]==plan["seedCombinedRevision"],"Unapproved baseline")
    require(result["passed"] and result["worldRevision"]==current["revision"],"Build not certified")
    old_regions={r["id"]:r["revision"] for r in previous["regions"]}
    new_regions={r["id"]:r["revision"] for r in current["regions"]}
    require(all(new_regions.get(k)==v for k,v in old_regions.items()),"Frozen source package changed")
    require(all(b["state"]=="reused" and b["quality"]["revision"]==old_regions[b["id"]]
                for b in result["batches"] if b["id"] in old_regions),"Prior packages were rebuilt")
    recovery={b["id"]:b["params"]["recovery"]["revision"] for b in plan["batches"] if "recovery" in b["params"]}
    require(all(b["state"]=="reused" and b.get("origin")=="certified-recovery" and
                b["quality"]["revision"]==recovery[b["id"]] for b in result["batches"] if b["id"] in recovery),
            "Prior independently validated expansion packages were not recovered")
    for id_,t in old.items():
        for key in ("index","bounds","origin","assets","metadata","buildingIds","coverage"):
            require(t[key]==new[id_][key],f"Frozen {id_} {key} changed")
    base_bytes={k:core_bytes(v,old) for k,v in old.items()}
    current_bytes={k:core_bytes(v,new) for k,v in new.items()}
    require(max(current_bytes.values())<=BUDGET,"A single core exceeds the byte budget")
    single=[s for key,s in smoke.items() if (key in ("first","second") or key in new) and s["active"]==[s["owner"]]]
    require({s["owner"] for s in single}==set(new),"Every core must pass actual browser traversal")
    route=[s for k,s in smoke.items() if k.startswith("route-")]
    require(len({s["owner"] for s in route})>=10,"Missing full-width connected route smoke")
    if plan["target"]=="connected-corridor":
        cells={tuple(t["index"]) for t in new.values()}
        seen={min(cells)}; frontier=list(seen)
        for x,y in frontier:
            for dx,dy in ((1,0),(-1,0),(0,1),(0,-1)):
                cell=x+dx,y+dy
                if cell in cells and cell not in seen: seen.add(cell);frontier.append(cell)
        require(seen==cells,"Combined world not connected")
        centers=[s for k,s in sorted(smoke.items()) if k.startswith("route-") and k.endswith("-center")]
        positions=[tuple(new[s["owner"]]["index"]) for s in centers]
        require(len(positions)>=34 and positions[0][0]==min(x for x,y in cells)
                and positions[-1][0]>=0 and all(abs(x-u)+abs(y-v)==1 for (x,y),(u,v) in zip(positions,positions[1:])),
                "Route must cross from Ciudad Vieja to Buceo without gaps")
    for s in single+route:
        require(s["residentAndReservedBytes"]<=BUDGET and len(s["active"])<=9 and not s["errors"] and
                not s["pending"] and s["owner"] in s["active"],"Browser resource budget or settlement failure")
    require(smoke["outside"]["residentAndReservedBytes"]==0,"Resources retained outside the map")
    added=set(new)-set(old)
    return {"kind":"regional-expansion-verification","previousRevision":previous["revision"],
            "currentRevision":current["revision"],"priorTiles":len(old),"newTiles":len(added),
            "totalTiles":len(new),"targetAreaM2":plan["targetAreaM2"],"preservedRegions":old_regions,"recoveredRegions":recovery,
            "addedBuildings":sum(new[k]["coverage"]["buildings"] for k in added),
            "addedProps":sum(new[k]["coverage"]["props"] for k in added),
            "singleCoreBytes":{"oldMax":max(base_bytes.values()),"sameCoresNewMax":max(current_bytes[k] for k in old),
                               "allNewMax":max(current_bytes.values()),"budget":BUDGET},
            "catalogAssetBytes":{"old":sum(a["bytes"] for t in old.values() for a in t["assets"].values()),
                                 "new":sum(a["bytes"] for t in new.values() for a in t["assets"].values())},
            "browserSingleCore":metrics(single),"browserRoute":metrics(route),
            "routeSamples":len(route),"routeCores":len({s["owner"] for s in route}),
            "routeSettledSeconds":{"max":max(s["settledSeconds"] for s in route),
                                  "median":statistics.median(s["settledSeconds"] for s in route)},
            "passed":True}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    for field in ("previous","current","plan","result","smoke","out"):
        p.add_argument("--"+field,type=Path,required=True)
    a=p.parse_args()
    report=verify(*(read(getattr(a,name)) for name in ("previous","current","plan","result","smoke")))
    a.out.write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report,indent=2))


if __name__=="__main__": main()
