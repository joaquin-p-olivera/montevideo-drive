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
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/overhead"


def views(lod):
    d = (3, 15, 40)[lod]
    yield (
        f"front-{d}",
        [
            0,
            2.58,
            d,
            0 if not lod else 0.18,
            7.6 if not lod else 1.3,
            7.51 if not lod else 4.9,
            0.98 if not lod else 0.78,
        ],
    )
    yield (
        f"angle-{d}",
        [0, 2.58, d, -0.79, 8.87 if not lod else 1.5, 8.37 if not lod else 5, 0.87],
    )
    yield f"compare-{lod}", [0, 2.58, 10, 0.51, 6.38, 7.35, 0.67]
    if not lod:
        yield "coil", [-0.32, 2.84, 1.61, -0.31, 5.94, 5.66, 0.76]
        yield "transformer", [0, 3.21, 2.35, 0.83, 8.21, 7.82, 1.01]
        yield "insulators", [0, 2.58, 2.92, -1.29, 10.12, 8.96, 0.85]
        yield "timber", [-10.8, 2.58, 2, 0.59, 1.48, 1.12, 1.12]
        yield "concrete", [0, 2.58, 2, -0.53, 1.55, 1.12, 1.14]
        yield "span", [-5.4, 2.58, 9, 0.14, 10.93, 7.69, 0.89]
        yield "crossing", [0, 9.78, 13, 1.57, 3.24, 5.3, 0.88]
        yield "street", [0, 2.58, 13, -0.88, 1.3, 4.98, 1.04]
        yield "plan", [0, 9.78, 2, 0, 29, 0, 0.93]
        yield "network", [0, 7, 23, -0.36, 14, 4.8, 0.93]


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
                "gardens": ROOT.parent / "gardens",
                "garages": ROOT.parent / "garages",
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
                args = [0, 2.58, math.hypot(x, 8), math.atan2(x, 8), 1.3, 5.12, 1.01]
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
            assert result["kitDraws"] == result["measuredKit"] == 7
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
