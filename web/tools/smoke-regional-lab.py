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
    args = parser.parse_args()
    args.screenshots.mkdir(parents=True, exist_ok=True)
    catalog = json.loads((args.world / "world.json").read_text())
    assert len(catalog["tiles"]) >= 2
    a, b = catalog["tiles"][:2]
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
                assert s["residentAndReservedBytes"] == s["desiredBytes"], s
                return s

            report["first"] = await_selection(a)
            page.screenshot(path=args.screenshots / "sector-first.png")
            # Cross the common boundary with an actual change of camera/world position.
            page.evaluate("(t) => regionalLab.move((t.bounds[0]+t.bounds[2])/2,(t.bounds[1]+t.bounds[3])/2)", b)
            report["second"] = await_selection(b)
            page.screenshot(path=args.screenshots / "sector-second.png")
            assert report["second"]["disposed"] > 0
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
