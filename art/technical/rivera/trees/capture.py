"""Bundle the isolated viewer in memory and render the complete camera matrix."""

import argparse
import base64
import io
import json
import logging
import os
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

LOGGER = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/trees"


def decode(data):
    return base64.b64decode(data.split(",")[1])


def save(page, name):
    data = page.evaluate("document.querySelector('canvas').toDataURL('image/jpeg',.94)")
    (OUTPUT / f"{name}.jpg").write_bytes(decode(data))


def motion(page, tree):
    # Repeat the two threshold poses with both meshes before moving again.
    route = [(d, 2 if d >= 31 else 1 if d >= 21 else 0) for d in range(40, 14, -1)]
    route.insert(10, (31, 1))
    route.insert(21, (21, 0))
    for lod in range(3):
        page.evaluate("args=>view(...args)", [tree, lod, 40, 0, True])
    frames = []
    for distance, lod in route:
        data = page.evaluate("args=>motion(...args)", [tree, distance, lod])
        frames.append(decode(data))
        LOGGER.info("%s frame %s: %s m, LOD %s", tree, len(frames) - 1, distance, lod)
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
            str(OUTPUT / f"walk-{tree}.mp4"),
        ],
        input=b"".join(frames + frames[-2:0:-1]),
        check=True,
    )


def main():
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser()
    parser.add_argument("--motion", action="store_true")
    args = parser.parse_args()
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
            route.fulfill(path=ROOT / path)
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
        page.evaluate("loadTrees()")
        if args.motion:
            for tree in (273, 172, 297):
                motion(page, tree)
            browser.close()
            return
        for tree in (273, 172, 297):
            for distance in (15, 40):
                masks = []
                for lod in range(3):
                    name = f"{tree}-{lod}-{distance}-0"
                    result = page.evaluate(
                        "args=>view(...args)", [tree, lod, distance, 0]
                    )
                    assert result["draws"] == 2 and result["materials"] == 2
                    stats[name] = result
                    LOGGER.info("%s %s", name, result)
                    png = decode(
                        page.evaluate("document.querySelector('canvas').toDataURL()")
                    )
                    rgb = np.asarray(Image.open(io.BytesIO(png)).convert("RGB"))
                    masks.append(np.any(rgb != rgb[0, 0], axis=2))
                    overlap = (masks[0] & masks[-1]).sum() / (
                        masks[0] | masks[-1]
                    ).sum()
                    result["silhouetteIoU"] = round(float(overlap), 5)
                    save(page, name)
                    if distance == 15 and lod in (0, 2):
                        annotated = page.evaluate("id=>annotate(id)", tree)
                        (OUTPUT / f"marks-{tree}-{lod}.jpg").write_bytes(
                            decode(annotated)
                        )
            for distance, angle in [(3, 10), (15, 35)]:
                page.evaluate("args=>view(...args)", [tree, 0, distance, angle, True])
                save(page, f"{tree}-0-{distance}-{angle}")
        for lod in range(3):
            result = page.evaluate("lod=>view(273,lod,55,0,true,true)", lod)
            assert result["draws"] == 6
            stats[f"block-{lod}"] = result
            if lod == 2:
                save(page, "block")
        browser.close()
    (OUTPUT / "stats.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    main()
