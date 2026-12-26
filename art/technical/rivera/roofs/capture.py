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
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/roofs"


def views(lod):
    d = (3, 15, 40)[lod]
    yield (
        f"front-{d}",
        [
            2.8,
            -5.5,
            d,
            0,
            6.23 if lod == 0 else 1.3,
            5.54 if lod == 0 else 4.52,
            1.05 if not lod else 0.68,
        ],
    )
    yield (
        f"angle-{d}",
        [2.8, -5.5, d, -0.71, 6.78 + lod * 4, 5.46, 0.92 if not lod else 0.72],
    )
    yield f"compare-{lod}", [0, -7, 10, 0.23, 9.6, 5.28, 0.72]
    if not lod:
        for name, x, z, level, h, d, a in [
            ("tank", -14.3, -5.3, 4.06, 0.76, 2.36, 0.64),
            ("heater", -10.8, -5.4, 4.06, 0.68, 2.67, -0.55),
            ("flue", -7.1, -5.1, 4.06, 1, 2.88, 0.57),
            ("aerial", -10.8, -8.8, 4.06, 1.52, 3.85, -0.68),
            ("access", -1.1, -8.65, 4.38, 1.33, 4.6, 0.35),
            ("dish", -3.9, -5, 4.38, 0.77, 2.12, 0.51),
            ("pv", 2.96, -8.65, 4.38, 0.51, 3.08, 0.65),
            ("parapet", 9, -3.5, 4.7, 0.28, 2.6, -0.98),
        ]:
            yield (
                name,
                [
                    x,
                    z,
                    d,
                    a,
                    level + h + (3.1 if name == "aerial" else 1.05),
                    level + h,
                    0.86,
                ],
            )
        yield "street", [0, -4, 18, -0.33, 1.3, 3.63, 0.99]
        yield "skyline", [0, -7.2, 21, 0.41, 15, 4.75, 1.08]
        yield "plan", [0, -7.2, 1, 0, 26, 4.4, 0.91]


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
                args = [0, -6, math.hypot(x, 12), math.atan2(x, 12), 1.3, 4.54, 0.72]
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
