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
OUTPUT = ROOT.parents[2] / "docs/art/technical/rivera"


def main():
    logging.basicConfig(level=logging.INFO)
    modules = ROOT.parents[2] / "web/node_modules"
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
            route.fulfill(path=ROOT / path)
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
        for model in sorted(ROOT.glob("*.glb")):
            distance = [3, 15, 40][int(model.stem[-1])]
            views = [(0, False), (45, False)]
            if model.stem == "coffee-0":
                views.append((45, True))
            for angle, display in views:
                result = page.evaluate(
                    "args=>window.capture(...args)",
                    [model.name, distance, angle, display],
                )
                result.update(bytes=model.stat().st_size, browser=browser.version)
                LOGGER.info("%s %s %s", model.name, angle, result)
                assert (
                    result["triangles"] > 0
                    and result["draws"] == 2
                    and result["materials"] == 2
                )
                assert stats.setdefault(model.name, result) == result
                data = page.evaluate(
                    "document.querySelector('canvas').toDataURL('image/jpeg',.94)"
                )
                pixels = base64.b64decode(data.split(",")[1])
                suffix = "-display" if display else ""
                (OUTPUT / f"{model.stem}-{angle}{suffix}.jpg").write_bytes(pixels)
        browser.close()
    (OUTPUT / "stats.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    main()
