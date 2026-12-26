"""Bundle the isolated viewer in memory and render the complete camera matrix."""

import base64
import json
import logging
import os
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

LOGGER = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/stops"


def views(lod):
    d = (3, 15, 40)[lod]
    for kind, x, angle in (
        ("timber", 0, -0.19),
        ("metal", 7.2, 0.19),
        ("pole", -10.8, 1.08),
    ):
        z = 4.35 if kind == "pole" else 2.55
        yield f"{kind}-{d}", [x, z, d, angle, 1.54, 1.34, 1.26 if lod == 0 else 0.82]
    yield f"compare-{lod}", [1.35, 2.55, 8, -0.35, 1.28, 1.4, 0.73]
    if lod == 0:
        yield "solano", [0, 2.6, 5.85, -0.72, 1.43, 1.46, 0.81]
        yield "shelter", [7.2, 2.6, 5.85, 0.71, 1.43, 1.46, 0.81]
        yield "plate", [-10.8, 4.35, 1.55, 1.28, 1.82, 2.42, 0.67]
        yield "roof", [0, 2.55, 4, 0.48, 4.76, 2.2]
        yield "bench", [0, 2.35, 1.95, 0.22, 1.16, 0.73]
        yield "pane", [7.2, 2.35, 2.3, -0.3, 1.27, 1.13]
        yield "approach", [0, 2.55, 7, -0.84, 1.24, 1.27]
        yield "passage", [0, 0.9, 4.4, -1.48, 1.6, 1.33]
        yield "boarding", [0, 3.6, 4.6, -0.15, 6.8, 0.32]


def main():
    logging.basicConfig(level=logging.INFO)
    modules = ROOT.parents[3] / "web/node_modules"
    bundle = subprocess.check_output(
        [modules / ".bin/esbuild", ROOT / "viewer.js", "--bundle", "--minify"],
        env={**os.environ, "NODE_PATH": str(modules)},
    )

    def serve(route):
        path = route.request.url.split("/")[-1]
        if not path:
            route.fulfill(
                content_type="text/html",
                body='<body style="margin:0"><canvas width="1920" height="1080"></canvas><script src="bundle.js"></script>',
            )
        elif path == "bundle.js":
            route.fulfill(content_type="application/javascript", body=bundle)
        elif path.endswith((".glb", ".png")):
            family = route.request.url.split("/")[-2]
            base = {
                "characters": ROOT.parents[2] / "characters",
                "sidewalks": ROOT.parent / "sidewalks",
                "garages": ROOT.parent / "garages",
                "windows": ROOT.parent / "windows",
                "entrances": ROOT.parent / "entrances",
            }.get(family, ROOT)
            route.fulfill(path=base / path)
        else:
            route.abort()

    stats = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        page = browser.new_page(viewport={"width": 1920, "height": 1080})
        page.route("**/*", serve)
        page.on("pageerror", lambda e: LOGGER.error(e))
        page.goto("http://rivera.test/")
        stats.update(browser=browser.version, renderer=page.evaluate("renderer"))
        for lod in range(3):
            result = page.evaluate("prepare", lod)
            LOGGER.info("LOD %s %s", lod, result)
            stats[f"lod{lod}"] = result
            assert result["kitDraws"] == 4
            assert result["draws"] == 15
            for name, args in views(lod):
                data = page.evaluate("args=>shoot(...args)", args)
                (OUTPUT / f"{name}.jpg").write_bytes(
                    base64.b64decode(data.split(",")[1])
                )
        browser.close()
    (OUTPUT / "stats.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    main()
