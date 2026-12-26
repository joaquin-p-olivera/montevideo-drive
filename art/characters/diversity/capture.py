"""Build the review scene in a temporary site using production assets."""

import base64
import json
import os
import shutil
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = ROOT / "docs/art/characters/diversity"
WEB = ROOT / "web"


def gallery(frames):
    font = "/usr/share/fonts/truetype/dejavu/DejaVuSans"
    regular, bold = [
        ImageFont.truetype(font + suffix + ".ttf", size)
        for suffix, size in [("", 21), ("-Bold", 30)]
    ]
    title = ImageFont.truetype(font + "-Bold.ttf", 39)
    pages = json.loads((HERE / "cast.json").read_text())
    actors = [a for page in pages for a in page["actors"]]
    headings = [
        "Los ocho originales",
        "Trabajo y vida cotidiana",
        "Generaciones",
        "Perfiles de Montevideo",
    ]
    for j, heading in enumerate(headings):
        sheet = Image.new("RGB", (1616, 1468), "#152731")
        draw = ImageDraw.Draw(sheet)
        draw.text((28, 22), heading, font=title, fill="#f6f3e8")
        draw.text(
            (1588, 46),
            f"MONTEVIDEO DRIVE   /   P3D      {j + 1:02}   —   04",
            font=regular,
            anchor="rm",
            fill="#7ee1c2",
        )
        for i in range(8):
            k = j * 8 + i
            actor = actors[k]
            x, y = 28 + i % 4 * 394, 94 + i // 4 * 680
            sheet.paste(Image.open(frames / f"c{k // 8}{k % 8:03}.jpg"), (x, y))
            draw.text((x + 6, y + 583), actor["name"], font=bold, fill="white")
            draw.text((x + 6, y + 624), actor["role"], font=regular, fill="#99e5d1")
            draw.text(
                (x + 375, y + 629),
                f"{k + 1:02}",
                font=regular,
                anchor="rm",
                fill="#cdd1c7",
            )
        sheet.save(OUT / f"grupo-{j + 1}.jpg", quality=92)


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
            f"--outfile={dest}/viewer.js",
        ],
        env=dict(os.environ, NODE_PATH=str(WEB / "node_modules")),
        check=True,
    )
    (site / "index.html").write_text(
        '<canvas></canvas><script type="module" src="./babylon/diversity/viewer.js"></script>'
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
        for street in (False, True):
            for j in range(4):
                page = browser.new_page()
                page.goto(f"http://127.0.0.1:{server.server_port}/")
                page.evaluate(f"start({j},{json.dumps(street)})")
                for i in range(150 if street else 8):
                    angle = 0.47 if i == 3 and j == 3 else 0.36
                    args = f"0,{i / 20}" if street else f"{i},0.32,{angle}"
                    raw = page.evaluate(f"sample({args})")
                    name = f"s{j * 150 + i:03}.jpg" if street else f"c{j}{i:03}.jpg"
                    (site / name).write_bytes(base64.b64decode(raw))
                if not street:
                    print(j, page.evaluate("measure()"))
                page.close()
        page = browser.new_page()
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        page.evaluate("start(3,'rest')")
        for i in range(120):
            raw = page.evaluate(f"sample(0,{i / 20})")
            (site / f"r{i:03}.jpg").write_bytes(base64.b64decode(raw))
        browser.close()
    server.shutdown()


def rest_video(site):
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-framerate",
            "20",
            "-i",
            site / "r%03d.jpg",
            "-c:v",
            "libx264",
            "-crf",
            "21",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            OUT / "descanso.mp4",
        ],
        check=True,
    )


def encode(site):
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-framerate",
            "20",
            "-i",
            site / "s%03d.jpg",
            "-c:v",
            "libx264",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            OUT / "rivera.mp4",
        ],
        check=True,
    )

    labels = [
        "01   /   Ocho originales",
        "02   /   Vida cotidiana",
        "03   /   Generaciones",
        "04   /   Montevideo",
    ]
    # Use identical time offsets in the four shots for a direct gait comparison.
    tracks = [
        f"[0:v]trim=start_frame={150 * i}:end_frame={150 * (i + 1)},setpts=PTS-STARTPTS,scale=640:360,"
        f"drawtext=text='{label}':fontsize=17:x=14:y=12:fontcolor=white:box=1:boxcolor=0x152731@0.88:boxborderw=7[p{i}]"
        for i, label in enumerate(labels)
    ]
    tracks.append("[p0][p1][p2][p3]xstack=inputs=4:layout=0_0|640_0|0_360|640_360")
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-i",
            OUT / "rivera.mp4",
            "-filter_complex",
            ";".join(tracks),
            "-r",
            "20",
            "-c:v",
            "libx264",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            OUT / "comparativa.mp4",
        ],
        check=True,
    )


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as tmp:
        site = Path(tmp)
        prepare(site)
        capture(site)
        gallery(site)
        encode(site)
        rest_video(site)
