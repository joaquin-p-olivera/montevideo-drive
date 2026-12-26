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
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/fences"


def views(lod):
    d = (3, 15, 40)[lod]
    yield f"front-{d}", [-1.8, -0.24, d, 0, 1.55, 1.04 if not lod else 1.98, 0.91]
    yield f"angle-{d}", [-1.8, -0.24, d, -0.68, 1.33, 1.09 if not lod else 1.92, 0.83]
    yield f"compare-{lod}", [-1.8, -0.24, 7, 0.22, 1.38, 1.49, 0.81]
    if not lod:
        for x, key in zip([-10.8, 0, 10.8], ["render", "brick", "wire"]):
            yield key, [x - 0.5, -0.24, 7.8, -0.18, 1.6, 1.66, 0.85]
            yield key + "-detail", [x + 0.3, -0.24, 1.91, 0.46, 1.36, 0.89, 0.93]
        yield "mail", [-1.05, -0.06, 0.86, 0.42, 1.41, 1.22, 0.86]
        yield "street", [-0.8, -0.24, 16, -0.19, 1.38, 1.89, 1.12]
        yield "plan", [0, -1, 9, -0.21, 15, 0, 1.12]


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
                x = -23 + i * 0.55
                lod = 2 if x < -19 else 1 if abs(x) > 9 else 0
                if lod != current:
                    page.evaluate("prepare", lod)
                    current = lod
                args = [
                    -1.8,
                    -0.24,
                    math.hypot(x, 6.4),
                    math.atan2(x, 6.4),
                    1.3,
                    2.0,
                    0.81,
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
            assert result["kitDraws"] == 8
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
