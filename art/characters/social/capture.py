"""Capture each simulation without varying the timestep with GPU speed."""
import base64
import shutil
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

out = Path(__file__).resolve().parents[3] / "docs/art/characters/social"
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
    for shot in (sys.argv[1:] or ["mate", "talk", "group"]):
        page = browser.new_page(viewport={"width": 800, "height": 450})
        page.on("pageerror", lambda error: print(error, flush=True))
        page.goto(f"http://127.0.0.1:8793/characters/social/?shot={shot}")
        page.wait_for_function("!!window.sample", timeout=120000)
        with subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe",
            "-framerate", "20", "-vcodec", "mjpeg", "-i", "-", "-c:v", "libx264",
            "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            str(out / f"{shot}.mp4")], stdin=subprocess.PIPE) as proc:
            for i in range(600 if shot == "group" else 280 if shot == "mate" else 200):
                frame = base64.b64decode(page.evaluate("i=>window.sample(i)", i))
                proc.stdin.write(frame)
                if i % 40 == 0:
                    print(shot, i, flush=True)
                if i == (148 if shot == "mate" else 86):
                    (out / f"{shot}.jpg").write_bytes(frame)
        assert proc.returncode == 0
        page.close()
    browser.close()
