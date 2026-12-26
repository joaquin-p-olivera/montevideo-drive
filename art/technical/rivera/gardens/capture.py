"""Bundle the isolated viewer in memory and render the complete camera matrix."""

import base64
import json
import logging
import math
import os
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

LOGGER = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/gardens"


def views(lod):
    d = (3, 15, 40)[lod]
    yield (
        f"front-{d}",
        [0, 0, d, 0, 1.6, 1.3 if lod == 0 else 2.8, 1.04 if lod == 0 else 0.76],
    )
    yield (
        f"angle-{d}",
        [1.0, 0.5, d, -0.65, 4.55 if lod == 0 else 1.32, 4.31 if lod == 0 else 3.3],
    )
    yield f"compare-{lod}", [-1.45, 0.35, 4, 0.35, 1.43, 1.04]
    if lod == 0:
        yield "fern", [-1.54, 0.49, 1.07, 0.49, 0.74, 0.36]
        yield "rosette", [-2.08, 0.57, 0.67, -0.55, 0.64, 0.24]
        yield "geranium", [-3.05, 0.44, 1.02, 0.29, 0.72, 0.285, 0.76]
        yield "ivy", [-2.57, 0.02, 2.48, -0.36, 1.3, 1.19, 1.04]
        yield "hedge", [2.4, 0.5, 1.96, -0.5, 1.20, 0.48]
        yield "balcony", [0.61, 0.54, 3.90, 0.49, 5.16, 4.55, 0.77]
        yield "entry", [-0.38, 0.38, 4.05, -0.65, 1.54, 1.59, 0.93]
        yield "street", [0, 0.42, 9, -0.59, 1.31, 2.65, 0.85]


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
                "entrances": ROOT.parent / "entrances",
                "balconies": ROOT.parent / "balconies",
                "sidewalks": ROOT.parent / "sidewalks",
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
                "document.querySelector('canvas').width=1280;document.querySelector('canvas').height=720"
            )
            frames = []
            current = None
            for i in range(61):
                x = -30 + i * 0.55
                lod = 2 if x < -22 else 1 if x < -9 else 0
                if lod != current:
                    page.evaluate("prepare", lod)
                    current = lod
                args = [0, 0, math.hypot(x, 6.4), math.atan2(x, 6.4), 1.3, 2.0, 0.81]
                frames.append(
                    base64.b64decode(
                        page.evaluate("a=>shoot(...a)", args).split(",")[1]
                    )
                )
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
                    OUTPUT / "approach.mp4",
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
            assert result["kitDraws"] == 5
            assert result["draws"] >= result["kitDraws"]
            for name, args in views(lod):
                data = page.evaluate("args=>shoot(...args)", args)
                (OUTPUT / f"{name}.jpg").write_bytes(
                    base64.b64decode(data.split(",")[1])
                )
        browser.close()
    (OUTPUT / "stats.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    main()
