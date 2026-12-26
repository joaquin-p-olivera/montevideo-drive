"""Render the same interaction at fixed simulation times, independent of GPU speed."""

import base64
import os
import shutil
import subprocess
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
WEB = ROOT / "web"
OUT = ROOT / "docs/art/characters/street"
SHOTS = {
    "grupo": (0, 30),
    "contenedor": (3, 6),
    "bolsa": (8.5, 7),
    "monedas": (19, 7),
    "rechazo": (20, 6),
}
FPS = 20


def prepare(site):
    dest = site / "babylon/diversity"
    shutil.copytree(WEB / "public/babylon/diversity", dest)
    for file in ("books-0.glb", "coffee-0.glb", "surface.png", "paint.png"):
        shutil.copyfile(ROOT / "art/technical/rivera" / file, dest / file)
    subprocess.run(
        [
            WEB / "node_modules/.bin/esbuild",
            HERE / "viewer.mjs",
            "--bundle",
            "--format=esm",
            f"--outfile={dest}/street.js",
        ],
        env=dict(os.environ, NODE_PATH=str(WEB / "node_modules")),
        check=True,
    )
    (site / "index.html").write_text(
        '<canvas></canvas><script type="module" src="./babylon/diversity/street.js"></script>'
    )


def capture(site):
    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=site)
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        page = browser.new_page()
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        page.evaluate("start()")
        for name in sys.argv[1:] or SHOTS:
            start, duration = SHOTS[name]
            for i in range(duration * FPS):
                raw = page.evaluate(
                    "([mode,t])=>sample(mode,t)", [name, start + i / FPS]
                )
                (site / f"{name}{i:04}.jpg").write_bytes(base64.b64decode(raw))
                if i % 40 == 0:
                    print(name, i, flush=True)
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-loglevel",
                    "error",
                    "-framerate",
                    str(FPS),
                    "-i",
                    site / f"{name}%04d.jpg",
                    "-c:v",
                    "libx264",
                    "-crf",
                    "21",
                    "-pix_fmt",
                    "yuv420p",
                    "-movflags",
                    "+faststart",
                    OUT / f"{name}.mp4",
                ],
                check=True,
            )
        browser.close()
    server.shutdown()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as tmp:
        site = Path(tmp)
        prepare(site)
        capture(site)
