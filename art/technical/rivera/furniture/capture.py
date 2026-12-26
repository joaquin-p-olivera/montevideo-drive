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
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/furniture"


def views(lod):
    d = (3, 15, 40)[lod]
    yield (
        f"front-{d}",
        [0.6, 2.02, d, 0, 1.32, 0.51 if not lod else 1.37, 0.78 if not lod else 0.57],
    )
    yield f"angle-{d}", [-4.2, 2.25, d, -0.73, 1.49, 0.52 if not lod else 1.44, 0.82]
    yield f"compare-{lod}", [0.6, 2.02, 2.25, 0.57, 1.21, 0.49, 0.71]
    if not lod:
        for key, x, z, d, h, y, a in [
            ("bench", 0.6, 2.02, 1.87, 1.09, 0.51, 0.56),
            ("back", 0.6, 2.02, 1.98, 1.38, 0.52, -2.72),
            ("rack", -10.2, 2.31, 1.72, 1.03, 0.45, 0.57),
            ("bollard", -3.35, 2.5, 1.38, 0.92, 0.48, 0.46),
            ("stone", 10.6, 2.46, 1.12, 0.73, 0.23, -0.52),
            ("rail", 6.6, 2.53, 2.15, 1.15, 0.52, -0.46),
            ("planter", -4.2, 2.25, 1.69, 1.43, 0.47, -0.16),
            ("joint", 0.6 + 0.666, 2.1, 0.69, 0.84, 0.51, 0.63),
        ]:
            yield key, [x, z, d, a, h, y, 0.83]
        yield "street", [0, 2.28, 10, -0.89, 1.31, 1.04, 0.83]
        yield "plan", [0, 1.5, 1, 0, 19, 0, 1.06]
        yield "walk", [-4.2, 1.56, 5, 1.46, 1.57, 0.88, 0.95]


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
                args = [0.6, 2.02, math.hypot(x, 6), math.atan2(x, 6), 1.3, 0.92, 0.77]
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
            assert result["kitDraws"] == result["measuredKit"] == 6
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
