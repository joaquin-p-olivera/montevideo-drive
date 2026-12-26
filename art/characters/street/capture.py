"""Render the same interaction at fixed simulation times, independent of GPU speed."""

import base64
import json
import os
from statistics import median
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
CONFLICT = {
    "v4-grupo": (0, 30),
    "v4-insistencia": (4, 6),
    "v4-discusion": (9, 6),
    "v4-empujon": (13, 4),
    "v4-golpe": (15.5, 4),
    "v4-testigos": (14, 7),
    "v4-acuerdo": (11, 8),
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


def subtitle(name, site):
    """Mux optional Spanish dialogue without recompressing the video."""
    start, duration = CONFLICT[name]
    branch = "argue" if name == "v4-acuerdo" else "fight"
    lines = json.loads((WEB / "src/babylon/conflict-lines.json").read_text())
    cast = json.loads((WEB / "public/babylon/diversity/cast.json").read_text())
    names = {
        role: cast[i // 8]["actors"][i % 8]["name"]
        for role, i in (("first", 27), ("second", 24), ("helper", 7))
    }

    def stamp(t):
        return f"00:00:{t:06.3f}".replace(".", ",")

    cues = []
    for a, b, role, line, kind in lines:
        if kind not in ("all", "follow", branch):
            continue
        a, b = max(0, a - start), min(duration, b - start)
        if b - a >= 0.55:
            cues.append(
                f"{len(cues)+1}\n{stamp(a)} --> {stamp(b)}\n{names[role]} — {line}\n\n"
            )
    if not cues:
        return
    track = site / f"{name}.srt"
    track.write_text("".join(cues), encoding="utf-8")
    movie = OUT / f"{name}.mp4"
    result = site / f"{name}.mp4"
    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error", "-i", movie, "-i", track,
            "-map", "0:v", "-map", "1:s", "-c:v", "copy", "-c:s", "mov_text",
            "-metadata:s:s:0", "language=spa", "-disposition:s:0", "default",
            "-movflags", "+faststart", result,
        ],
        check=True,
    )
    shutil.move(result, movie)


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
        names = sys.argv[1:] or SHOTS
        if names == ["benchmark"]:
            page.evaluate("sample('v4-grupo', 14)")
            page.evaluate("sample('v4-grupo', 15)")
            values = page.evaluate("benchmark()")
            for n, times in enumerate(values):
                print(n * 2, len(times), median(times), flush=True)
            names = []
        for name in (CONFLICT if names == ["v4"] else names):
            start, duration = (SHOTS | CONFLICT)[name]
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
            if name in CONFLICT:
                subtitle(name, site)
        browser.close()
    server.shutdown()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as tmp:
        site = Path(tmp)
        prepare(site)
        capture(site)
