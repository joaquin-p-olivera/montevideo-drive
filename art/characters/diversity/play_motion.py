"""Capture the standard Play entry with its deterministic review camera."""

from capture import (
    WEB,
    OUT,
    Path,
    SimpleHTTPRequestHandler,
    ThreadingHTTPServer,
    partial,
    threading,
    sync_playwright,
    shutil,
    json,
)
import sys
import time

DEST = OUT.parent / "movimiento-urbano-v4"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def record(page, root, folder, version):
    page.add_init_script("""let seed4=17;
        Math.random=()=> (seed4=(Math.imul(1664525,seed4)+1013904223)>>>0)/4294967296""")
    page.goto(root + "play.html?test=1&hour=15&renderer=webgl", wait_until="domcontentloaded")
    page.wait_for_function("window.ready || window.failed", timeout=240000)
    page.locator("#start:enabled").click(timeout=120000)
    page.keyboard.press("v")
    ev = page.evaluate
    ev("()=>{for(let i=0;i<138;i++) study.tick(1/30)}")
    rows = []
    for i in range(60):
        t0 = time.perf_counter()
        actor = ev(
            """async i=>{
          const a=study.roster().find(p=>p.id===0);
          const u=i/59, angle=1.68+.76*u;
          await study.view([a.x+2.82*Math.cos(angle),a.y+2.82*Math.sin(angle),a.z+1.25,
            a.x,a.y,a.z+.95], 1/12);
          return study.roster().find(p=>p.id===0);
        }""",
            i,
        )
        assert actor["key"] == "f11"
        actor["view_ms"] = round((time.perf_counter() - t0) * 1000, 2)
        rows.append(actor)
        page.screenshot(path=str(folder / f"{version}-{i:03}.jpg"), quality=95, timeout=90000)
        if i % 10 == 0:
            print(version, i, actor, flush=True)
    metrics = ev("""()=>{const costs=[];
      for(let i=0;i<330;i++){
        const start=performance.now();
        study.tick(1/30);
        if(i>=30) costs.push(performance.now()-start);
      }
      return {costs,visible:study.roster().length}
    }""")
    (folder / f"{version}.json").write_text(json.dumps(dict(rows=rows, **metrics)))
    if version == "new":
        page.keyboard.press("f")
        page.keyboard.down("w")
        for i in range(72):
            if i == 17:
                page.keyboard.up("w")
                page.keyboard.down("s")
            if i == 36:
                page.keyboard.up("s")
                page.keyboard.press("f")
                page.keyboard.down("w")
            ev("study.keyframe(1/12)")
            if i % 12 == 0:
                print(i, ev("study.observer().mode"), flush=True)
            page.screenshot(path=str(folder / f"route-{i:03}.jpg"), quality=93, timeout=90000)


def measure(page, root, version):
    """No review hooks. Sample actual presentation cadence after the first ten frames."""
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(root + "play.html", wait_until="domcontentloaded")
    page.locator("#start:enabled").click(timeout=240000)
    assert page.evaluate("!window.study && !document.querySelector('#loading')")
    result = page.evaluate("""async ()=>{
      const times=[];
      for(let i=0;i<41;i++){
        times.push(await new Promise(requestAnimationFrame));
      }
      const samples=times.slice(11).map((t,i)=>t-times[i+10]);
      const ms=samples.reduce((a,b)=>a+b);
      const sorted=[...samples].sort((a,b)=>a-b);
      const canvas=document.querySelector('#world');
      return {url:location.pathname+location.search,width:canvas.width,height:canvas.height,
        models:performance.getEntriesByType('resource').filter(r=>r.name.endsWith('.glb.gz')).length,
        frames:samples.length,fps:+(samples.length*1000/ms).toFixed(2),
        medianMs:+((sorted[14]+sorted[15])/2).toFixed(2),p95Ms:+sorted[28].toFixed(2),
        intervals:samples.map(v=>+v.toFixed(2))};
    }""")
    assert not errors and result["models"] > 0, (errors, result)
    DEST.mkdir(exist_ok=True, parents=True)
    (DEST / f"play-{version}.json").write_text(json.dumps(result, indent=2) + "\n")
    print(version, result, flush=True)


if __name__ == "__main__":
    folder = Path(sys.argv[1]).resolve()
    folder.mkdir(exist_ok=True)
    handler = partial(Quiet, directory=str(WEB / "public"))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
        )
        page = browser.new_page(viewport={"width": 640, "height": 360})
        page.on("pageerror", lambda e: print(e, flush=True))
        if sys.argv[2] == "old":
            page.route(
                "**/babylon/civilian-game.js*",
                lambda r: r.fulfill(path=sys.argv[3], content_type="text/javascript"),
            )
        root = f"http://127.0.0.1:{server.server_port}/"
        if "--measure" in sys.argv:
            measure(page, root, sys.argv[2])
        else:
            record(page, root, folder, sys.argv[2])
        browser.close()
        server.shutdown()
