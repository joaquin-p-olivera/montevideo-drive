"""Capture matching shots in two checkouts, then assemble them side by side."""
import base64
import shutil
import subprocess
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
from capture import OUT, prepare


def record(site, dest):
    dest.mkdir(exist_ok=True, parents=True)
    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=site)
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        for name, group, pair in [("rostros", 1, (2, 3)), ("marcha", 3, (7, 4))]:
            page = browser.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            page.evaluate("g=>start(g,true)", group)
            for shot, actor in enumerate(pair):
                for frame in range(80):
                    data = page.evaluate("a=>compare(...a)", [actor, frame/20, name=="rostros"])
                    (dest / f"{name}{shot*80+frame:03}.jpg").write_bytes(base64.b64decode(data))
                print(name, actor, flush=True)
            page.close()
        browser.close()
    server.shutdown()


def combine(before, after):
    for name in ("rostros","marcha"):
        labels = [
            f"[{i}:v]pad=480:624:0:48:0x112431,drawtext=text='{label}':"
            f"x=20:y=13:fontsize=19:fontcolor={color}[p{i}]"
            for i,(label,color) in enumerate([("ANTES","white"),("AHORA","0x98efd3")])
        ]
        subprocess.run([
            "ffmpeg","-y","-loglevel","error","-framerate","20","-i",before/f"{name}%03d.jpg",
            "-framerate","20","-i",after/f"{name}%03d.jpg",
            "-filter_complex",";".join(labels+["[p0][p1]hstack=inputs=2"]),
            "-c:v","libx264","-crf","17","-pix_fmt","yuv420p","-movflags","+faststart",OUT/f"{name}.mp4"
        ],check=True)


if __name__=="__main__":
    if len(sys.argv)==3:
        combine(Path(sys.argv[1]),Path(sys.argv[2]))
    else:
        with TemporaryDirectory() as tmp:
            prepare(Path(tmp))
            record(Path(tmp),Path(sys.argv[1]))
