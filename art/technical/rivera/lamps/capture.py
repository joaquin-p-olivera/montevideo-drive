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
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/lamps"


def views(lod):
    d = (10, 15, 40)[lod]
    for night in (False, True):
        label = "night" if night else "day"
        yield f"{label}-{d}", [-3.6, 3.4, d, -0.18, 1.45, 4.65, night, 1.02]
        if lod == 0:
            yield f"driver-{label}", [-1, 3.4, 10, -1.03, 1.3, 4.45, night, 1.08]
            for kind, x in (("arc", 0), ("classic", -7.2)):
                yield f"{kind}-{label}", [x, 3.8, 3, -0.98, 7.46, 8.11, night, 0.55]
                if not night:
                    yield (
                        f"{kind}-foot",
                        [x, 2.58, 1.65, -1.03, 1.02, 0.61, False, 0.91],
                    )
    if lod == 0:
        for kind, x in (("arc", 0), ("classic", -7.2)):
            yield f"{kind}-grade", [x, 2.58, 0.92, -1.12, 0.31, 0.15, False, 0.56, 0.05]
    yield f"compare-{lod}", [0, 3.8, 6, -1.06, 4.8, 8, False, 0.47]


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
