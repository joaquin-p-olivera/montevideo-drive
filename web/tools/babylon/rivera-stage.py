"""Run an isolated dry run alongside Play with the unpacked southern rivera40 fixture."""
import argparse
import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WEB / "tools"))
from visual import serve  # noqa: E402


def metrics(cdp):
    return {row["name"]: row["value"] for row in cdp.send("Performance.getMetrics")["metrics"]}


def run(folder, output, public):
    files = {"world.json": folder / "world.json", "selection.json": folder / "selection/selection.json"}
    for name in ["applied/x0_y-8-props.glb", "applied/x1_y-8-props.glb", "recovery/approved/x1_y-8.glb"]:
        files[name] = folder / "selection" / name
    with TemporaryDirectory() as tmp, serve(public) as root, sync_playwright() as pw:
        script = Path(tmp) / "stage.js"
        subprocess.run([WEB / "node_modules/.bin/esbuild", "tools/babylon/rivera-stage.mjs",
                        "--bundle", "--target=es2022", "--outfile=" + str(script)], cwd=WEB, check=True)
        browser = pw.chromium.launch(args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
        page = browser.new_page(viewport={"width": 800, "height": 450})
        page.set_default_timeout(240000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        prefix = root + "__rivera40/"
        page.route(prefix + "**", lambda r: r.fulfill(path=files[r.request.url.removeprefix(prefix)]))
        page.goto(root + "play.html?test=1&renderer=webgl&riveraStage=1", wait_until="commit")
        page.wait_for_function("window.ready || window.failed")
        assert page.evaluate("window.ready === true"), errors
        report = {"browser": browser.version, "backend": page.locator("#backend").text_content()}
        assert report["backend"] == "WebGL 2"
        page.add_script_tag(path=str(script))
        page.evaluate("async () => {window.runStage = await window.riveraStage()}")
        cdp = page.context.new_cdp_session(page)
        cdp.send("Performance.enable", {"timeDomain": "threadTicks"})
        # Streamed kits can finish after study.frame. Wait for three stable draws
        # before the control. Keep the same paused simulation across all cases.
        reference = None
        before = page.evaluate("study.frame(-1, 3.5, 1)")
        keys = ["player", "facades", "triangles", "meshCount", "textures"]
        stable = 0
        report["warmup"] = []
        for _ in range(64):
            current = page.evaluate("study.settle()")
            sample = {k: current[k] for k in ["queuedUploads", "queuedReleases", "meshCount", "textures"]}
            report["warmup"].append(sample)
            print(sample, flush=True)
            idle = not (current["queuedUploads"] or current["queuedReleases"] or current["network"]["pending"])
            assert not current["network"]["errors"]
            stable = stable + 1 if idle and all(current[k] == before[k] for k in keys) else 0
            before = current
            if stable == 3:
                break
        assert stable == 3, "Play scene still changing"
        for mode in ["control", "variant", "corrupt"]:
            before = page.evaluate("study.stats()")
            print(mode, "starting", flush=True)
            start = metrics(cdp)
            result = page.evaluate("""async mode => {
              const frames=[];
              const job=window.runStage(mode);
              for(let i=0;i<4;i++){
                const t=performance.now();
                await study.settle();
                const submitted=performance.now();
                await new Promise(requestAnimationFrame);
                frames.push([submitted-t,performance.now()-t]);
              }
              return {stage:await job,frames};
            }""", mode)
            end = metrics(cdp)
            after = page.evaluate("study.stats()")
            for key in keys:
                assert before[key] == after[key], (key, before[key], after[key])
            identity = {k: after[k] for k in keys}
            if reference is None:
                reference = identity
                report["play"] = reference
            assert identity == reference and not errors, errors
            stage = result["stage"]
            assert stage["peak"] == (0 if mode == "control" else 179016)
            assert stage["prepared"] == (mode == "variant")
            assert stage["disposed"] == {"control": 0, "variant": 3, "corrupt": 2}[mode]
            assert stage.get("error") == ("Checksum incorrecto" if mode == "corrupt" else None)
            assert not any(stage[k] for k in ["remaining", "sceneMeshes", "sceneGeometry"])
            result["threadMs"] = (end["ThreadTime"] - start["ThreadTime"]) * 1000
            result["heapDelta"] = end["JSHeapUsedSize"] - start["JSHeapUsedSize"]
            report[mode] = result
            print(mode, result, flush=True)
            output.write_text(json.dumps(report, indent=2))
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--public", type=Path, default=WEB / "public")
    args = parser.parse_args()
    run(args.folder.resolve(), args.output, args.public.resolve())
