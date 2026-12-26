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

from playwright.sync_api import sync_playwright

from art.technical.rivera.generate import build_shell

LOGGER = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/interiors"


def views(lod):
    d = (3, 15, 40)[lod]
    yield f"front-{d}", [3.32, 0, d, 0, 1.48, 1.61, 1.06 if not lod else 0.59]
    yield f"angle-{d}", [-2.08, 0, d, -0.59, 1.36, 1.52, 1.02 if not lod else 0.6]
    yield f"compare-{lod}", [-7.48, 0, 3.22, 0.31, 1.51, 1.43, 0.8]
    if not lod:
        for shop, x in zip(
            ("market", "pharmacy", "bakery", "cafe"),
            (-8.1, -2.7, 2.7, 8.1),
            strict=True,
        ):
            yield shop, [x + 0.62, 0, 2.82, 0.06, 1.56, 1.59, 0.85]
            yield shop + "-side", [x + 0.62, -1.41, 3.32, -0.47, 1.56, 1.39, 0.72]
            yield shop + "-detail", [x + 1.54, -1.48, 2.04, 0.14, 1.46, 1.31, 0.89]
        yield "street", [0, 0, 11, -0.63, 1.31, 1.81, 0.86]
        yield "row", [0, 0, 14, 0, 1.38, 1.84, 0.89]


def render(front):
    for lod in range(3):
        shell = build_shell("coffee", lod, 5.4, furnished=False)
        shell.output = front
        shell.save(f"coffee-{lod}")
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
        page.on(
            "console",
            lambda msg: LOGGER.warning(msg.text[:200]) if msg.type == "error" else None,
        )
        page.goto("http://rivera.test/")
        stats.update(browser=browser.version, renderer=page.evaluate("renderer"))
        if "--motion" in sys.argv:
            page.evaluate(
                "document.querySelector('canvas').width=1280;document.querySelector('canvas').height=720"
            )
            frames = []
            current = None
            for i in range(61):
                x = -30 + i * 0.6
                lod = 2 if x < -23 else 1 if abs(x) > 10 else 0
                if lod != current:
                    page.evaluate("prepare", lod)
                    current = lod
                args = [
                    3.32,
                    0,
                    math.hypot(x, 5.4),
                    math.atan2(x, 5.4),
                    1.3,
                    1.63,
                    0.78,
                ]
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
            assert result["kitDraws"] == result["measuredKit"] == 4
            assert result["draws"] >= result["kitDraws"]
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
