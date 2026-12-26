"""Record the local viewer at fixed simulation times. Run after starting the HTTP server."""

import base64
import logging
import shutil
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

LOG = logging.getLogger(__name__)
OUT = Path(__file__).resolve().parents[3] / "docs/art/characters/v3"
VIEWS = {"woman": 13, "man": 13, "group": 30}


def capture(page, view):
    page.goto("http://127.0.0.1:8790/v3/?fixed&view=" + view)
    page.wait_for_function("!!window.sample", timeout=90000)
    stats = page.evaluate("window.metrics")
    LOG.info("%s %s %s", view, stats, page.evaluate("sample(3.4)"))
    for row in stats[1:] if view != "group" else stats:
        assert row["radius"] <= 0.1 and row["peak"] < 5
    if view != "group":
        assert stats[1]["mean"] < stats[0]["mean"]
        checks = page.evaluate("verify()")
        LOG.info("GE %s %s", view, checks)
        for case in checks:
            assert case["peak"] < (17 if case["rate"] == 30 else 5)
            if case["name"] != "route":
                assert 0.2 < case["width"] < 0.4
        page.evaluate("sample(3.4)")
    page.screenshot(path=OUT / (view + ".png"))
    page.evaluate(
        """(view)=>{
    const out=document.createElement('canvas');out.width=1120;out.height=630;
    const c=out.getContext('2d');
    window.frame=(t)=>{
    const {label}=sample(t);c.drawImage(document.querySelector('canvas'),0,0);
    c.fillStyle='#112633';c.fillRect(0,0,1120,43);
    if(view!=='group')c.fillRect(559,43,2,587);
    c.font='bold 16px sans-serif';c.fillStyle='#f2f3f4';
    c.fillText(view==='group'?'P3D   /   Movimiento humano v3':view==='woman'?'Base   /   Peatona  #406':'Base   /   Peatón  #401',22,28);
    c.fillStyle='#94e6ce';c.fillText(view==='group'?'Seis peatones en simultáneo':'P3D   /   v3',582,28);
    c.fillStyle='#ffffff';c.font='15px sans-serif';
    const text=view==='group'?t.toFixed(1)+' s':label;
    c.fillText(text,1098-c.measureText(text).width,28);
    return out.toDataURL('image/jpeg',.94).split(',')[1];
    }}""",
        view,
    )
    frames = VIEWS[view] * 24
    command = [
        "ffmpeg",
        "-y",
        "-loglevel",
        "error",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-framerate",
        "24",
        "-i",
        "-",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "19",
        "-movflags",
        "+faststart",
        str(OUT / (view + ".mp4")),
    ]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as proc:
        for i in range(frames):
            proc.stdin.write(
                base64.b64decode(page.evaluate("(t)=>window.frame(t)", i / 24))
            )
    if proc.returncode:
        raise subprocess.CalledProcessError(proc.returncode, command)


def main():
    logging.basicConfig(level=logging.INFO)
    OUT.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        page = browser.new_page(viewport={"width": 1120, "height": 630})
        page.on("pageerror", lambda error: LOG.error("%s", error))
        for view in sys.argv[1:] or VIEWS:
            capture(page, view)
        browser.close()


if __name__ == "__main__":
    main()
