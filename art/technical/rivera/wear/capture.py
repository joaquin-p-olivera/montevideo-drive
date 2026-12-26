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
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/wear"


def views(lod):
    d = (3, 15, 40)[lod]
    yield f"broken-lod{lod}", [-1.8, 0.6, 1.07, 0.28, 1.43, 0, 0.88]
    if not lod:
        yield "broken-close", [-1.8, 0.6, 0.64, 0.52, 0.41, -0.018, 0.83]
        yield "broken-walk", [-1.8, 0.6, 1.4, -0.43, 1.57, 0, 0.95]
        yield "broken-before", [-1.8, 0.6, 1.4, -0.43, 1.57, 0, 0.95, True]
        yield "broken-road", [-1.8, 0.6, 5.4, 0.31, 1.26, 0.34, 0.52]
    for clean in (True, False):
        tag = "before" if clean else "after"
        yield (
            f"{tag}-{d}",
            [
                0.6,
                0,
                d,
                0,
                1.42,
                0.73 if not lod else 1.74,
                0.91 if not lod else 0.64,
                clean,
            ],
        )
        if not lod:
            yield f"street-{tag}", [-1, 0, 8, -0.78, 1.32, 1.16, 0.8, clean]
            yield f"walk-{tag}", [0.6, 0.62, 1.35, -0.33, 1.6, 0, 0.9, clean]
    yield f"compare-{lod}", [0.6, 0, 2.35, 0.55, 1.15, 0.56, 0.83]
    if not lod:
        for key, x in [
            ("damp", -10.2),
            ("rust", -4.2),
            ("spall", 0.6),
            ("fissure", 6.6),
        ]:
            yield key, [x, 0, 1.58, -0.23, 0.86, 0.52, 0.92]
        yield "slab", [-4.2, 0.63, 0.83, -0.5, 1.46, 0, 0.99]
        yield "patch", [0.6, 0.63, 0.69, 0.14, 1.44, 0, 0.95]
        yield "chips", [0.32, 0, 0.82, -0.76, 0.67, 0.44, 0.8]
        yield "detail", [6.43, 0, 0.68, 0.45, 0.79, 0.55, 0.78]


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
                args = [0.6, 0, math.hypot(x, 5.9), math.atan2(x, 5.9), 1.3, 1.04, 0.76]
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
            assert result["kitDraws"] == result["measuredKit"] == 9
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
