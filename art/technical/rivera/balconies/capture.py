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
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/balconies"


def trials():
    for style in ("iron", "glass", "solid"):
        yield "single", style, 0
    for lod in range(3):
        yield "corner", "glass", lod
        yield "facade", "iron", lod
        yield "block", "iron", lod


def views(kind, lod):
    if kind == "single":
        return [(3, 0, False), (3, 35, False)]
    if kind == "corner":
        return [(15, 40, True), (3, 40, True)] if lod == 0 else [(15, 40, True)]
    if kind == "facade":
        return [((3, 15, 40)[lod], 0, True), (16, 0, False)]
    return [(40, 0, False)] if lod == 2 else []


def motion(page, grids):
    # Double exposure at each LOD boundary, then render the return independently.
    route = [
        (lod, d)
        for lod, far, near in ((2, 40, 25), (1, 25, 9), (0, 9, 3))
        for d in range(far, near - 1, -1)
    ]
    frames = []
    current = None
    for lod, distance in route + route[-2::-1]:
        if lod != current:
            page.evaluate(
                "opts=>prepare(opts)",
                {"kind": "facade", "style": "iron", "lod": lod, "grids": grids},
            )
            current = lod
        data = page.evaluate("walk", distance)
        frames.append(base64.b64decode(data.split(",")[1]))
        LOGGER.info("LOD %d at %d m", lod, distance)
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "image2pipe",
            "-framerate",
            "12",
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
    LOGGER.info(
        "%d/%d identical frame pairs",
        sum(a == b for a, b in zip(frames[:39], frames[:39:-1], strict=True)),
        39,
    )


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
            base = ROOT.parent / "windows" if "/windows/" in route.request.url else ROOT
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
        grids = json.loads((OUTPUT.parent / "windows/stats.json").read_text())[
            "block-0"
        ]["states"]
        if "--motion" in sys.argv:
            page.evaluate(
                "document.querySelector('canvas').width=1280; document.querySelector('canvas').height=720"
            )
            motion(page, grids)
            browser.close()
            return
        for kind, style, lod in trials():
            options = {"kind": kind, "style": style, "lod": lod, "grids": grids}
            result = page.evaluate("opts=>prepare(opts)", options)
            name = f"{kind}-{style}-{lod}"
            LOGGER.info("%s %s", name, result)
            stats[name] = result
            assert result["draws"] == result["kitDraws"] + 2 * sum(
                k.startswith("windows/") for k in result["counts"]
            )
            for distance, angle, street in views(kind, lod):
                data = page.evaluate(
                    "args=>shoot(...args)", [kind, distance, angle, street]
                )
                (OUTPUT / f"{name}-{distance}-{angle}.jpg").write_bytes(
                    base64.b64decode(data.split(",")[1])
                )
        browser.close()
    (OUTPUT / "stats.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    main()
