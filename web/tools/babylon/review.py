"""Render matched 720p views of the controls and the enhanced scene. SwiftShader only validates images and features."""
import argparse
import json
import os
from pathlib import Path
import sys

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
from visual import serve


def capture(browser, url, backend, folder, steps):
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if not r.ok else None)
    page.on("requestfailed", lambda r: errors.append(r.url))
    page.set_default_timeout(180000)
    page.goto(f"{url}babylon.html?renderer={backend}&test", wait_until="commit")
    page.wait_for_function("window.ready || window.failed")
    if page.evaluate("window.failed"):
        raise RuntimeError(errors)
    rows = []

    def frame(name, index, t=0, ssr=True, wet=True, initial=False, plane=True, grade=True):
        stats = (page.evaluate("study.stats()") if initial else
                 page.evaluate("args => study.frame(...args)", [index, t, ssr, wet, plane, grade]))
        if (stats["webgpu"] != (backend != "webgl") or stats["ssr"] != ssr
                or stats["enhanced"] != (backend == "v2")
                or (backend == "v2" and (stats["planar"] != (plane and wet) or stats["graded"] != grade))
                or stats["wet"] != wet or stats["index"] != index
                or (stats["width"], stats["height"]) != (1280, 720)):
            raise RuntimeError(stats)
        path = folder / f"{backend}-{name}.png"
        page.screenshot(path=path)
        print(path.name, stats, flush=True)
        if errors:
            raise RuntimeError(errors)
        rows.append(dict(file=path.name, **stats))
        with Image.open(path) as im:
            if im.size != (1280, 720) or ImageStat.Stat(im.convert("L")).stddev[0] < 12:
                raise RuntimeError(f"Unexpected capture {path}")
            return im.convert("RGB")

    for i in range(4):
        on = frame(f"{i}-on", i, initial=i == 0)
        if i == 0:
            first = on
        off = frame(f"{i}-off", i, ssr=False)
        diff = ImageChops.difference(on, off).crop((0, 480, 1280, 720))
        delta = sum(ImageStat.Stat(diff).mean) / 3
        if delta < 1.0:
            raise RuntimeError(f"SSR did not change the road in view {i}: {delta}")
        rows[-1]["bottomThirdMeanAbsoluteDifference"] = round(delta, 3)
    variants = [("dry", dict(wet=False))]
    if backend == "v2":
        variants = [("ssr-only", dict(plane=False)), ("neutral", dict(grade=False))] + variants
    for label, params in variants:
        modified = frame("0-" + label, 0, **params)
        delta = sum(ImageStat.Stat(ImageChops.difference(first, modified)).mean) / 3
        if delta < 0.25:
            raise RuntimeError(f"Switch {label} has no effect: {delta}")
        rows[-1]["meanAbsoluteDifference"] = round(delta, 3)
    for k in range(steps):
        frame(f"move-{k:03}", 0, 2.4 * k / max(1, steps-1) - 1.2)
    page.close()
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path)
    parser.add_argument("--steps", type=int, default=0)
    parser.add_argument("--backend", choices=("babylon", "webgl", "v2"))
    args = parser.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    with serve(TOOLS.parent / "public") as root, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"), args=[
            "--enable-unsafe-webgpu", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--enable-features=Vulkan", "--use-vulkan=swiftshader",
        ])
        report = {}
        for engine in ([args.backend] if args.backend else ["v2", "babylon", "webgl"]):
            report[engine] = capture(browser, root, engine, args.out, args.steps)
            (args.out / "captures.json").write_text(json.dumps(report, indent=2))
        if not args.backend and report["babylon"][0]["triangles"] != report["webgl"][0]["triangles"]:
            raise RuntimeError("Different geometry")
        if not args.backend and report["v2"][0]["triangles"] <= report["babylon"][0]["triangles"]:
            raise RuntimeError("The enhanced geometry is missing")
        browser.close()
