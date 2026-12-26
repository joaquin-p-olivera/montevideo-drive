"""Bundle the isolated viewer in memory and render the complete camera matrix."""

import base64
import json
import logging
import os
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

LOGGER = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/utilities"


def views(lod):
    distance = (3, 15, 40)[lod]
    yield f"front-{distance}", [0.96, 4.99, distance, 0]
    yield f"angle-{distance}", [0, 4.7, distance, 41]
    yield f"comparison-{lod}", [0, 5, 9, 17]
    if lod == 0:
        yield "split", [0.96, 5.02, 1.35, 24, 5]
        yield "aged", [-2.64, 5.02, 1.45, -29, 5.17]
        yield "box", [-1.37, 3.3, 1.42, 31, 3.21]
        yield "bypass", [-1.59, 2.6, 1.52, 49, 2.65]
        yield "foot", [-1.59, 0.38, 1.4, 35, 0.69]
        yield "head", [-1.59, 12.64, 1.45, -30, 12.48]
        yield "brackets", [0.96, 4.83, 1.22, 39, 4.17]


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
        if "--motion" in sys.argv:
            page.evaluate(
                "document.querySelector('canvas').width=1280; document.querySelector('canvas').height=720"
            )
            page.evaluate("prepare", 0)
            frames = [
                base64.b64decode(page.evaluate("passBy", i).split(",")[1])
                for i in range(61)
            ]
            subprocess.run(
                [
                    "ffmpeg",
                    "-loglevel",
                    "error",
                    "-y",
                    "-f",
                    "image2pipe",
                    "-framerate",
                    "20",
                    "-vcodec",
                    "mjpeg",
                    "-i",
                    "pipe:0",
                    "-c:v",
                    "libx264",
                    "-threads",
                    "3",
                    "-crf",
                    "17",
                    "-pix_fmt",
                    "yuv420p",
                    "-movflags",
                    "+faststart",
                    OUTPUT / "pass.mp4",
                ],
                input=b"".join(frames),
                check=True,
            )
            browser.close()
            return
        for lod in range(3):
            result = page.evaluate("prepare", lod)
            LOGGER.info("LOD %s %s", lod, result)
            stats[f"lod{lod}"] = result
            assert result["kitDraws"] == 7
            assert result["draws"] == 16
            for name, args in views(lod):
                data = page.evaluate("args=>shoot(...args)", args)
                (OUTPUT / f"{name}.jpg").write_bytes(
                    base64.b64decode(data.split(",")[1])
                )
        browser.close()
    (OUTPUT / "stats.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    main()
