"""Paired renders with the same Babylon viewers, changing only the asset source."""

import base64
import json
import logging
import os
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from art.technical.rivera.generate import build_shell

from .audit import BASE, OUTPUT, REPO, ROOT, original

SHOTS = {
    "garages": [
        (0, "gate", [0, 3, 36]),
        (0, "entry", [3.6, 3, -21]),
        (0, "wood", [-14.4, 3, 0]),
        (0, "paving", [7.2, 3.9, 15, 0.28, -0.2, 1.26]),
        (1, "drive", [0, 15, 36]),
        (2, "far", [0, 40, 36]),
    ],
    "fences": [
        (0, "brick", [0.3, -0.24, 1.91, 0.46, 1.36, 0.89, 0.93]),
        (0, "fence", [-1.8, -0.24, 3, -0.68, 1.33, 1.09, 0.83]),
    ],
    "awnings": [(0, "cloth", [3.6, 0, 4.3, -0.39, 4.35, 2.58, 0.91])],
    "stops": [
        (0, "bench", [0, 2.35, 1.95, 0.22, 1.16, 0.73]),
        (0, "stop", [0, 2.6, 5.85, -0.72, 1.43, 1.46, 0.81]),
    ],
    "balconies": [
        (0, "balcony", ["corner", 3, 40, True]),
        (0, "windows", ["corner", 15, 40, True]),
    ],
}


def render(browser, folder, family, baseline, bundle):
    page = browser.new_page(viewport={"width": 1440, "height": 810})
    errors = []

    def serve(route):
        path = route.request.url.removeprefix("http://rivera.test/")
        if not path:
            route.fulfill(
                content_type="text/html",
                body='<body style="margin:0"><canvas width="1440" height="810"></canvas><script src="bundle.js"></script>',
            )
        elif path == "bundle.js":
            route.fulfill(content_type="application/javascript", body=bundle)
        elif path.endswith((".glb", ".png")):
            group, _, file = path.rpartition("/")
            if group == "front":
                asset = (folder if file.endswith(".glb") else ROOT) / file
            elif group == "characters":
                asset = REPO / "art" / path
            else:
                asset = ROOT / (group or family) / file
            if baseline and asset.is_relative_to(ROOT):
                data = original(asset)
            else:
                data = asset.read_bytes()
            route.fulfill(
                body=data,
                content_type="image/png"
                if file.endswith(".png")
                else "model/gltf-binary",
            )
        else:
            route.abort()

    page.route("**/*", serve)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto("http://rivera.test/")
    result = {}
    version = "before" if baseline else "after"
    for lod, name, args in SHOTS[family]:
        if lod not in result:
            opts = lod
            if family == "balconies":
                grids = json.loads((OUTPUT.parent / "windows/stats.json").read_text())[
                    "block-0"
                ]["states"]
                opts = {"kind": "corner", "style": "glass", "grids": grids, "lod": lod}
            stats = page.evaluate("opts=>prepare(opts)", opts)
            result[lod] = {k: stats[k] for k in ("triangles", "draws", "materials")}
            logging.getLogger(__name__).info(
                "%s %s %s %s", version, family, lod, result[lod]
            )
        data = page.evaluate("args=>shoot(...args)", args)
        (OUTPUT / f"{name}-{version}.jpg").write_bytes(
            base64.b64decode(data.split(",")[1])
        )
    if errors:
        raise RuntimeError(errors)
    page.close()
    return result


def main():
    logging.basicConfig(level=logging.INFO)
    modules = REPO / "web/node_modules"
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        folder = Path(tmp)
        for shop in ("books", "coffee"):
            model = build_shell(shop, 0, 5.4)
            model.output = folder
            model.save(f"{shop}-0")
        browser = pw.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        stats = {"browser": browser.version, "baseline": BASE}
        for family in SHOTS:
            bundle = subprocess.check_output(
                [
                    modules / ".bin/esbuild",
                    ROOT / family / "viewer.js",
                    "--bundle",
                    "--minify",
                ],
                env={**os.environ, "NODE_PATH": str(modules)},
            )
            before = render(browser, folder, family, True, bundle)
            after = render(browser, folder, family, False, bundle)
            assert before == after, (family, before, after)
            stats[family] = after
        browser.close()
        (OUTPUT / "scenes.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    main()
