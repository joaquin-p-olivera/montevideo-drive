"""Bundle the isolated viewer in memory and render the complete camera matrix."""

import base64
import io
import json
import logging
import os
import subprocess
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

LOGGER = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/windows"


def trials():
    for family, state in [("aluminium", 0), ("wood", 1), ("iron", 0)]:
        for angle in (0, 45):
            yield (
                f"{family}-{angle}",
                {
                    "layout": "detail",
                    "distance": 3,
                    "lod": 0,
                    "angle": angle,
                    "family": family,
                    "state": state,
                },
            )
    for lod in range(3):
        for layout, distance in [("gallery", 11), ("facade", 15), ("block", 45)]:
            yield (
                f"{layout}-{lod}",
                {"layout": layout, "distance": distance, "lod": lod, "angle": 0},
            )
    for lod, distance in enumerate((3, 15, 40)):
        yield (
            f"approach-{distance}",
            {"layout": "approach", "distance": distance, "lod": lod, "angle": 0},
        )
    yield "street-2", {"layout": "facade", "distance": 40, "lod": 2, "angle": 45}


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
        stats.update(browser=browser.version, renderer=page.evaluate("renderer"))
        for name, options in trials():
            result = page.evaluate("args=>window.capture(args)", options)
            if "frames" in result:
                frames = [
                    Image.open(io.BytesIO(base64.b64decode(data.split(",")[1])))
                    for data in result.pop("frames")
                ]
                frames[0].save(
                    OUTPUT / "lateral.webp",
                    save_all=True,
                    append_images=frames[1:] + frames[-2:0:-1],
                    duration=50,
                    loop=0,
                    lossless=True,
                )
            LOGGER.info("%s: %s", name, result)
            assert result["draws"] == 2 * len(result["groups"])
            assert (
                result["materials"] == 2
                and sum(result["groups"].values()) == result["windows"]
            )
            stats[name] = {**options, **result}
            if options["layout"] in ("block", "facade") and name not in (
                "block-2",
                "facade-1",
                "street-2",
            ):
                continue
            data = page.evaluate(
                "document.querySelector('canvas').toDataURL('image/jpeg',.94)"
            )
            (OUTPUT / f"{name}.jpg").write_bytes(base64.b64decode(data.split(",")[1]))
        browser.close()
    for lod in range(3):
        assert stats[f"block-{lod}"]["states"] == stats["block-0"]["states"]
    for distance in (3, 15, 40):
        assert stats[f"approach-{distance}"]["states"] == stats["facade-1"]["states"]
    for grid in stats["block-0"]["states"]:
        assert len(set(zip(*grid, strict=True))) == len(grid[0])
        for line in [*grid, *zip(*grid, strict=True)]:
            assert all(len(set(line[i : i + 3])) > 1 for i in range(len(line) - 2))
    (OUTPUT / "stats.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    main()
