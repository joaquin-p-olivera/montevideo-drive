"""Compare two unminified Play bundles with the same city and a blocking WebGL fence."""
import argparse
import json
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
from visual import serve

PREPARE = """async ([width, height]) => {
  document.querySelector('#start').click();
  const {sim, engine} = review;
  engine.resolution(true, width, height);
  sim.reset(1, {cars: 0, people: 0});
  await sim.ready();
  window.begin = async sky => {
    const hour = document.querySelector('#hour');
    const night = sky === 'night' || (sky === 'rain' && sim.drive.model === 'taxi');
    hour.value = (night ? 22 : 13) * 60;
    hour.dispatchEvent(new Event('input'));
    const weather = document.querySelector('#weather');
    weather.value = sky === 'rain' ? 'rain' : 'clear';
    weather.dispatchEvent(new Event('change'));
    sim.reset(1, {cars: 0, people: 0});
    sim.step(0, new Set());
    await sim.ready();
    for (let i=0; i<90; i++) sim.step(1/60, new Set());
  };
  const gl = document.querySelector('#world').getContext('webgl2');
  const px = new Uint8Array(4);
  window.sample = n => {
    const times = [];
    for (let i=0; i<n; i++) {
      const t = performance.now();
      sim.drive.car.v = 8;
      sim.step(1/60, new Set(['KeyW']));
      const {x,y,z}=sim.drive.state();
      engine.setPose({eye:[x+114,z-13.3,194-y],aim:[x+116,z-14.3,188-y],fov:.57});
      engine.draw();
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
      times.push(+(performance.now()-t).toFixed(2));
    }
    if (gl.isContextLost() || gl.getError()) throw Error('Invalid WebGL sample');
    return times;
  };
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return [gl.drawingBufferWidth, gl.drawingBufferHeight, info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)];
}"""


def setup(browser, root, model, bundle, errors, hardware):
    # No changes to the published runtime. Expose the existing test objects only
    # to this local page so encoding and frame scheduling stay out of the timer.
    js = bundle.read_text(encoding="utf-8")
    marker = "window.study = {"
    if js.count(marker) != 1:
        raise ValueError(f"Expected an unminified Play test entry in {bundle}")
    js = js.replace(marker, "window.review = {sim, engine}; " + marker)
    width, height = (1280, 720) if hardware else (576, 324)
    viewport = {"width": width, "height": height} if hardware else {"width": 1152, "height": 648}
    page = browser.new_page(viewport=viewport)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.route("**/babylon/civilian-game.js*", lambda r: r.fulfill(body=js, content_type="application/javascript"))
    page.set_default_timeout(360000)
    page.goto(f"{root}play.html?renderer=webgl&test&hour=13&weather=clear&vehicle={model}", wait_until="commit")
    page.wait_for_function("window.failed || !document.querySelector('#start').disabled")
    if page.evaluate("!!window.failed"):
        raise RuntimeError(errors)
    size = page.evaluate(PREPARE, [width, height])
    print(bundle, size, file=sys.stderr)
    if size[:2] != [width, height]:
        raise RuntimeError(f"Unexpected drawing buffer size {size}")
    if hardware:
        require_hardware(size[2])
    return page, size[2]


def require_hardware(renderer):
    software = ("swiftshader", "llvmpipe", "softpipe", "software", "basic render", "lavapipe", "swrast")
    if not renderer or any(name in renderer.lower() for name in software):
        raise RuntimeError(f"Physical GPU required, renderer reported {renderer!r}")


def compare(browser, root, bundles, count, hardware=False):
    errors = []
    for model in ("gt", "taxi"):
        runs = {key: setup(browser, root, model, path, errors, hardware) for key, path in bundles.items()}
        tabs = {key: run[0] for key, run in runs.items()}
        if hardware and runs["before"][1] != runs["after"][1]:
            raise RuntimeError("The two versions are running on different adapters")
        for i, sky in enumerate(("day", "night", "rain")):
            if hardware and sky != ("night" if model == "gt" else "day"):
                continue
            order = list(tabs)
            if (i % 2 == 0) != (model == "gt"):
                order.reverse()
            times = {key: [] for key in tabs}
            for key in order:
                tabs[key].bring_to_front()
                tabs[key].evaluate("s => begin(s)", sky)
                tabs[key].evaluate("sample(3)")
            for key in order + order[::-1]:
                tabs[key].bring_to_front()
                times[key].extend(tabs[key].evaluate("n => sample(n)", count))
            if errors:
                raise RuntimeError(errors)
            fps = {k: 1000 * len(v) / sum(v) for k, v in times.items()}
            result = dict(model=model, sky=sky, ms=times, fps=fps)
            if hardware:
                result.update(renderer=runs["before"][1], resolution=[1280, 720])
            print(json.dumps(result), flush=True)
        for tab in tabs.values():
            tab.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--chromium")
    parser.add_argument("--hardware", action="store_true",
                        help="Check GT night and taxi day at 720p on a physical GPU in a visible browser")
    parser.add_argument("--count", type=int, help="Frames per half of the run (default 60 with --hardware, else 4)")
    args = parser.parse_args()
    if args.count is None:
        args.count = 60 if args.hardware else 4
    if args.count < 1:
        parser.error("count must be positive")
    with serve(TOOLS.parent / "public") as root, sync_playwright() as pw:
        flags = ["--disable-dev-shm-usage"]
        if args.hardware:
            flags.extend(["--enable-gpu", "--disable-software-rasterizer"])
        else:
            flags.append("--enable-unsafe-swiftshader")
        browser = pw.chromium.launch(executable_path=args.chromium, headless=not args.hardware, args=flags)
        compare(browser, root, {"before": args.before, "after": args.after}, args.count, args.hardware)
        browser.close()
