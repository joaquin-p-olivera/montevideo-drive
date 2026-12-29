"""Headless Chromium smoke test, using actual generated regional GLBs."""
import argparse
import json
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--world", required=True, type=Path)
    parser.add_argument("--screenshots", required=True, type=Path)
    parser.add_argument("--owners", type=Path, help="Additional single-core visits for an intermediate batch")
    args = parser.parse_args()
    args.screenshots.mkdir(parents=True, exist_ok=True)
    catalog = json.loads((args.world / "world.json").read_text())
    assert len(catalog["tiles"]) >= 2
    a, b = catalog["tiles"][:2]
    owners = None
    if args.owners:
        selection = json.loads(args.owners.read_text())
        owners = set(selection["owners"])
        assert selection["revision"] == catalog["revision"]
        assert {a["id"], b["id"]} <= owners <= {t["id"] for t in catalog["tiles"]}
    by_cell={tuple(t["index"]):t for t in catalog["tiles"]}
    seen={tuple(a["index"])}; queue=list(seen)
    for x,y in queue:
        for dx,dy in ((1,0),(-1,0),(0,1),(0,-1)):
            cell=x+dx,y+dy
            if cell in by_cell and cell not in seen:
                seen.add(cell);queue.append(cell)
    connected=len(seen)==len(by_cell)
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=args.world))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    report = {}
    try:
        with sync_playwright() as p:
            opts = {"headless": True, "args": ["--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                                              "--disable-dev-shm-usage"]}
            if os.getenv("CHROMIUM_PATH"):
                opts["executable_path"] = os.environ["CHROMIUM_PATH"]
            browser = p.chromium.launch(**opts)
            page = browser.new_page(viewport={"width": 1280, "height": 760})
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{server.server_port}/?radius=0&test=1")
            page.wait_for_function("window.regionalLab !== undefined", timeout=60000)

            def await_selection(tile):
                page.wait_for_function("""id => {
                  const s = regionalLab.snapshot();
                  return s.owner === id && !s.pending.length && s.desired.length > 0 &&
                    s.loaded.length === s.desired.length && s.triangles > 0 &&
                    !Object.keys(s.errors).length;
                }""", arg=tile["id"], timeout=60000)
                s = page.evaluate("regionalLab.snapshot()")
                assert s["active"] == [tile["id"]], s
                expected = set(tile["buildingIds"])
                for dep in tile["buildingDependencies"]:
                    expected.update(dep["ids"])
                assert set(s["visibleBuildingIds"]) == expected, (s, expected)
                assert len(s["visibleBuildingIds"]) == len(expected), s
                assert s["geometries"] > 0 and s["drawCalls"] > 0, s
                assert s["residentAndReservedBytes"] == s["desiredBytes"] <= 32*1024*1024, s
                center = [(tile["bounds"][j]+tile["bounds"][j+2])/2 for j in (0,1)]
                assert s["worldPosition"][:2] == center, s
                verify_transforms(s)
                return s

            def verify_transforms(s):
                rx, ry, rz = s["renderOrigin"]
                x, y, z = s["worldPosition"]
                assert s["cameraRenderPosition"] == [x-rx, z-rz, -(y-ry)], s
                for layer in s["layerTransforms"].values():
                    x, y, z = layer["origin"]
                    assert layer["position"] == [x-rx, z-rz, -(y-ry)], layer

            report["first"] = await_selection(a)
            page.screenshot(path=args.screenshots / "sector-first.png")
            # Cross the common boundary with an actual change of camera/world position.
            page.evaluate("(t) => regionalLab.move((t.bounds[0]+t.bounds[2])/2,(t.bounds[1]+t.bounds[3])/2)", b)
            report["second"] = await_selection(b)
            page.screenshot(path=args.screenshots / "sector-second.png")
            assert report["second"]["disposed"] > 0
            for i,tile in enumerate(catalog["tiles"][2:],2):
                if owners is not None and tile["id"] not in owners:
                    continue
                page.evaluate("(t) => regionalLab.move((t.bounds[0]+t.bounds[2])/2,(t.bounds[1]+t.bounds[3])/2)", tile)
                report[tile["id"]] = await_selection(tile)
                if len(catalog["tiles"])<=50 or i%5==0:
                    page.screenshot(path=args.screenshots / (tile["id"]+".png"))
            # The gap between our two distant batches must not produce any geometry.
            if catalog.get("regions") and not connected:
                for i, distance in enumerate(catalog["regionDistances"]):
                    midpoint = distance["midpointXY"]
                    x, y = midpoint
                    # Adjacent batches now intentionally share a boundary. Only
                    # distant pairs represent a geographic gap.
                    # A larger continuous city can have non-adjacent batches
                    # more than 2 km apart but still have full coverage between them.
                    # Only Buceo-to-Centro pairs represent the still-unbuilt gap.
                    if distance["centerDistanceM"] < 2000 or "buceo" not in distance["regions"]:
                        continue
                    assert not any(t["bounds"][0]<=x<t["bounds"][2] and t["bounds"][1]<=y<t["bounds"][3]
                                   for t in catalog["tiles"]), "Buceo diagnostic midpoint is not in an uncovered gap"
                    page.evaluate("(p) => regionalLab.move(...p)", midpoint)
                    page.wait_for_function("""() => {
                      const s=regionalLab.snapshot();
                      return s.missing && !s.loaded.length && !s.pending.length &&
                        !s.geometries && !s.triangles && !s.residentAndReservedBytes;
                    }""", timeout=30000)
                    gap = page.evaluate("regionalLab.snapshot()")
                    assert gap["worldPosition"][:2] == midpoint
                    verify_transforms(gap)
                    report[f"gap-{i}"] = gap
                    page.screenshot(path=args.screenshots / f"gap-{i}.png")
            page.get_by_role("button", name="Salir del mapa").click()
            page.wait_for_function("""() => {
              const s = regionalLab.snapshot();
              return s.missing && !s.pending.length && !s.loaded.length &&
                !s.geometries && !s.triangles && !s.residentAndReservedBytes;
            }""", timeout=30000)
            report["outside"] = page.evaluate("regionalLab.snapshot()")
            page.screenshot(path=args.screenshots / "outside.png")
            # Inject one invalid payload to verify the checksum and explicit recovery.
            path = a["assets"]["terrain"]["path"]
            page.route(f"**/{path}", lambda route: route.fulfill(status=200,
                       body=b"x"*a["assets"]["terrain"]["bytes"], content_type="application/octet-stream"))
            page.get_by_role("button", name=a["id"], exact=True).click()
            page.wait_for_function("""() => Object.values(regionalLab.snapshot().errors)
                 .some(e => e.includes('Checksum incorrecto'))""", timeout=30000)
            report["checksumFailure"] = page.evaluate("regionalLab.snapshot()")
            page.unroute(f"**/{path}")
            page.get_by_role("button", name="Reintentar").click()
            report["reloaded"] = await_selection(a)
            # Exercise the normal radius=80m at the common corner of the 2x2
            # Centro batch, in addition to single-core diagnostic mode.
            if catalog.get("regions"):
                c = next(r for r in catalog["regions"] if r["id"] == "centro")
                center = [(c["bounds"][j]+c["bounds"][j+2])/2 for j in (0,1)]
                centre_tiles = [t for t in catalog["tiles"] if t["id"] in c["tileIds"]]
                assert sum(v["bytes"] for t in centre_tiles for v in t["assets"].values()) <= 32*1024*1024
                page.goto(f"http://127.0.0.1:{server.server_port}/?test=1")
                page.wait_for_function("window.regionalLab !== undefined", timeout=60000)
                page.evaluate("(p) => regionalLab.move(...p)", center)
                page.wait_for_function("""ids => {
                  const s=regionalLab.snapshot();
                  return s.active.length===ids.length && ids.every(id=>s.active.includes(id)) &&
                    !s.pending.length && s.loaded.length===s.desired.length && s.triangles>0 &&
                    !Object.keys(s.errors).length;
                }""", arg=c["tileIds"], timeout=60000)
                prefetched = page.evaluate("regionalLab.snapshot()")
                expected = set(bid for t in centre_tiles for bid in t["buildingIds"])
                expected.update(bid for t in centre_tiles for d in t["buildingDependencies"] for bid in d["ids"])
                assert set(prefetched["visibleBuildingIds"]) == expected
                assert len(prefetched["visibleBuildingIds"]) == len(expected)
                assert prefetched["worldPosition"][:2] == center
                verify_transforms(prefetched)
                report["centro-prefetch"] = prefetched
                page.screenshot(path=args.screenshots / "centro-prefetch.png")
            # Test directional prefetch across the independently generated
            # Centro-east boundary, starting 128 m away (outside radius=80).
            if catalog.get("crossBatchValidation"):
                first=next(t for t in catalog["tiles"] if t["id"]=="x-24_y-12")
                next_tile=next(t for t in catalog["tiles"] if t["id"]=="x-23_y-12")
                x,y=[(first["bounds"][j]+first["bounds"][j+2])/2 for j in (0,1)]
                page.evaluate("(p) => regionalLab.move(...p)",[x,y,[0,0]])
                def settled():
                    page.wait_for_function("""() => {
                      const s=regionalLab.snapshot();
                      return !s.pending.length && s.loaded.length===s.desired.length &&
                        s.loaded.length>0 && !Object.keys(s.errors).length;
                    }""",timeout=60000)
                    snap=page.evaluate("regionalLab.snapshot()")
                    verify_transforms(snap)
                    assert len(snap["visibleBuildingIds"])==len(set(snap["visibleBuildingIds"]))
                    assert snap["residentAndReservedBytes"]<=32*1024*1024
                    return snap
                stationary=settled()
                assert next_tile["id"] not in stationary["active"]
                # Simulated speed 45 m/s; only the lab camera, not game physics.
                page.evaluate("(p) => regionalLab.move(...p)",[x,y,[45,0]])
                approaching=settled()
                assert next_tile["id"] in approaching["predicted"],approaching
                assert next_tile["id"]+"/terrain" in approaching["loaded"]
                report["cross-batch-prefetch"]=approaching
                page.screenshot(path=args.screenshots/"cross-batch-prefetch.png")
                # Sample just before, exactly on, and just beyond the global
                # boundary; both surfaces already resident during the crossing.
                for label,offset in (("before",-1),("on",0),("after",1)):
                    page.evaluate("(p) => regionalLab.move(...p)",[first["bounds"][2]+offset,y,[45,0]])
                    snap=settled()
                    assert snap["owner"]==(first["id"] if offset<0 else next_tile["id"]),snap
                    for id_ in [first["id"],next_tile["id"]]:
                        assert all(id_+"/"+layer in snap["loaded"] for layer in ("terrain","streets","buildings","props"))
                    assert snap["missing"] is False
                    report["cross-batch-"+label]=snap
                    page.screenshot(path=args.screenshots/("cross-batch-"+label+".png"))
            if len(catalog["tiles"]) >= 50:
                import time
                # Find a cardinally connected route from westernmost urban core
                # to the eastern edge of Centro (not the separate Buceo pair).
                urban = by_cell if connected else {k:t for k,t in by_cell.items() if k[0]<0}
                start=min(urban,key=lambda k:(k[0],abs(k[1]+12),k[1]))
                finish=max(urban,key=lambda k:(k[0],-abs(k[1]+12),-k[1]))
                parent={start:None}; queue=[start]
                for cell in queue:
                    if cell==finish: break
                    for dx,dy in ((1,0),(0,1),(0,-1),(-1,0)):
                        next_cell=cell[0]+dx,cell[1]+dy
                        if next_cell in urban and next_cell not in parent:
                            parent[next_cell]=cell; queue.append(next_cell)
                assert finish in parent,"Urban route disconnected"
                path=[]; cell=finish
                while cell is not None:
                    path.append(cell);cell=parent[cell]
                path.reverse()
                assert len(path)>=(34 if connected else 10),path
                route=[]
                for i,cell in enumerate(path):
                    t=urban[cell]
                    x,y=[(t["bounds"][j]+t["bounds"][j+2])/2 for j in (0,1)]
                    nxt=path[min(i+1,len(path)-1)]
                    vel=[45*(nxt[j]-cell[j]) for j in (0,1)]
                    # Start at center, and approach exactly to the near edge,
                    # then continue along adjacent centers. No teleports across holes.
                    samples=[("center",[x,y])]
                    if nxt!=cell:
                        samples.append(("edge",[x+vel[0]/45*127,y+vel[1]/45*127]))
                    for kind,pos in samples:
                        begin=time.monotonic()
                        page.evaluate("(p) => regionalLab.move(...p)",[*pos,vel])
                        snap=settled()
                        assert snap["owner"]==t["id"] and t["id"] in snap["active"],snap
                        assert all(t["id"]+"/"+layer in snap["loaded"] for layer in ("terrain","streets","buildings","props")),snap
                        assert len(snap["active"])<=9 and not snap["missing"],snap
                        expected={bid for active in snap["active"] for bid in next(v for v in catalog["tiles"] if v["id"]==active)["buildingIds"]}
                        expected.update(bid for active in snap["active"] for dep in next(v for v in catalog["tiles"] if v["id"]==active)["buildingDependencies"] for bid in dep["ids"])
                        assert set(snap["visibleBuildingIds"])==expected,snap
                        snap["settledSeconds"]=round(time.monotonic()-begin,3)
                        route.append({"tile":t["id"],"sample":kind,"position":pos})
                        report[f"route-{i:02d}-{kind}"]=snap
                    if i in (0,len(path)//2,len(path)-1):
                        page.screenshot(path=args.screenshots/f"urban-route-{i:02d}.png")
                (args.screenshots/"urban-route.json").write_text(json.dumps(route,indent=2)+"\n")
            assert not errors, errors
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
    (args.screenshots / "smoke-report.json").write_text(json.dumps(report, indent=2)+"\n")
    print(json.dumps({k: {m: v[m] for m in ("owner","active","geometries","triangles","drawCalls",
                                           "residentAndReservedBytes","disposed","errors")}
                      for k,v in report.items()}, indent=2))


if __name__ == "__main__":
    main()
