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
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/entrances"


def trials():
    for style in ("bronze", "grille", "timber"):
        yield "single", style, 0, [(3, 0), (3, 38)]
    for lod in range(3):
        yield (
            "street",
            "mixed",
            lod,
            [((3, 15, 40)[lod], 0), ((3, 15, 40)[lod], -35), (10, 18)],
        )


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
            base = {"windows": ROOT.parent / "windows", "shop": ROOT.parent}.get(
                family, ROOT
            )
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
        for kind, style, lod, views in trials():
            options = {"kind": kind, "style": style, "lod": lod}
            result = page.evaluate("opts=>prepare(opts)", options)
            name = f"{kind}-{style}-{lod}"
            LOGGER.info("%s %s", name, result)
            stats[name] = result
            assert result["draws"] == result["kitDraws"] + 2 * sum(
                "/" in k for k in result["counts"]
            )
            for distance, angle in views:
                data = page.evaluate("args=>shoot(...args)", [distance, angle])
                (OUTPUT / f"{name}-{distance}-{angle}.jpg").write_bytes(
                    base64.b64decode(data.split(",")[1])
                )
        browser.close()
    (OUTPUT / "stats.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    main()
