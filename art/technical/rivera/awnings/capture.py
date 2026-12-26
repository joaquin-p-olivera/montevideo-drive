"""Bundle the isolated viewer in memory and render the complete camera matrix."""

import base64
import json
import logging
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from art.technical.rivera.generate import build_shell
from playwright.sync_api import sync_playwright

LOGGER = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/awnings"


def views(lod):
    d = (3, 15, 40)[lod]
    for shop, x, side in (("books", 3.6, 1), ("coffee", -3.6, -1)):
        for angle in (0, 45):
            target = x + side * 1.87 if angle and lod == 0 else x
            yield (
                f"{shop}-{d}-{angle}",
                [target, 0, d, -side * math.radians(angle), 1.65, 1.65, 1.28],
            )
        if lod == 0:
            yield shop, [x, 0, 6.1, side * 0.62, 2.05, 1.95, 0.86]
            yield shop + "-top", [x, 0, 4.3, -side * 0.39, 4.35, 2.58, 0.91]
            yield (
                shop + "-blade",
                [x + side * 2.58, 0.52, 1.33, side * 1.13, 2.87, 3.17, 0.81],
            )
            yield (
                shop + "-frame",
                [x + side * 1.82, 0.4, 1.14, -side * 0.62, 1.93, 2.68, 0.94],
            )
    yield f"compare-{lod}", [0, 0, 9, -0.36, 1.28, 2.01, 0.92]


def render(front):
    for shop in ("books", "coffee"):
        for lod in range(3):
            kit = build_shell(shop, lod, 5.4)
            kit.output = front
            kit.save(f"{shop}-{lod}")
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
                "front": front if path.endswith(".glb") else ROOT.parent,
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
            for i in range(81):
                x = -38 + i * 0.5
                lod = 2 if x < -26 else 1 if x < -10 else 0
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
            assert result["kitDraws"] == 6
            assert result["draws"] == 13
            for name, args in views(lod):
                data = page.evaluate("args=>shoot(...args)", args)
                (OUTPUT / f"{name}.jpg").write_bytes(
                    base64.b64decode(data.split(",")[1])
                )
        browser.close()
    (OUTPUT / "stats.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        render(Path(folder))
