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
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/bins"


def views(lod):
    distance = (3, 15, 40)[lod]
    yield f"front-{distance}", [0, 3.95, distance, 0]
    yield f"angle-{distance}", [0, 3.95, distance, 38, 1.22]
    yield f"comparison-{lod}", [0, 3.95, 6, 25]
    if lod == 0:
        yield "steel", [7.2, 3.95, 3, -38]
        yield "basket", [8.47, 2.4, 1.55, 139, 1.25, 0.55]
        yield "worn", [1.27, 2.4, 1.33, 98, 1.07, 0.55]
        yield "curb", [0, 3.95, 3, 145, 1.65]
        yield "pedal", [0, 3.95, 1.75, 17, 0.22, 0.19]
        yield "parking", [-1.6, 4, 6, -10, 4.2, 0.4]
        yield "path", [1.27, 1.45, 3.6, 84, 1.56, 1.05]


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
                "entrances": ROOT.parent / "entrances",
                "characters": ROOT.parents[2] / "characters",
                "models": ROOT.parents[3] / "web/public/models/buceo",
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
        clean = "--clean" in sys.argv
        for lod in range(3):
            result = page.evaluate("args=>prepare(...args)", [lod, clean])
            LOGGER.info("LOD %s %s", lod, result)
            stats[f"lod{lod}"] = result
            assert result["kitDraws"] == 4 + int(clean)
            assert result["draws"] == 15 + int(clean)
            assert result["counts"]["worn"] == result["counts"]["basket"] == 2
            assert result["counts"].get("clean", 0) == int(clean)
            for name, args in views(lod):
                if clean:
                    if not name.startswith(("angle-", "front-")):
                        continue
                    name = "clean-" + name
                data = page.evaluate("args=>shoot(...args)", args)
                (OUTPUT / f"{name}.jpg").write_bytes(
                    base64.b64decode(data.split(",")[1])
                )
        browser.close()
    (OUTPUT / ("clean-stats.json" if clean else "stats.json")).write_text(
        json.dumps(stats, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
