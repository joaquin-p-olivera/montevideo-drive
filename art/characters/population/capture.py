"""Render the two silent showcase reels at fixed simulation times."""

import base64
import json
import logging
import shutil
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[2] / "docs/art/characters/population"
PEOPLE = json.loads((HERE / "people.json").read_text())
LOG = logging.getLogger(__name__)
FRAME = """
p=>{
const canvas=document.createElement('canvas')
canvas.width=1120;canvas.height=630
const ctx=canvas.getContext('2d')
window.frame=(t,close,png)=>{
sample(t,close)
ctx.drawImage(document.querySelector('canvas'),0,0)
ctx.fillStyle='#102632';ctx.fillRect(0,0,1120,43)
ctx.fillStyle='#97e5ce';ctx.font='bold 17px sans-serif'
ctx.fillText(p?p.name+'   /   '+p.height.toFixed(2).replace('.',',')+' m':'Montevideo Drive   /   Diversidad humana',24,28)
ctx.fillStyle='#eef3ef';ctx.font='15px sans-serif'
const label=!p?'Ocho peatones   ·   Movimiento v3':close?'Retrato    /    '+p.key.toUpperCase():p.styles.map(s=>s.name).join('    /    ')
ctx.fillText(label,1096-ctx.measureText(label).width,28)
return canvas.toDataURL(png?'image/png':'image/jpeg',.95).split(',')[1]
}
}"""


def render(page, mode):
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
        "18",
        "-movflags",
        "+faststart",
        str(OUT / (mode + ".mp4")),
    ]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as proc:
        for p in PEOPLE if mode == "cast" else [None]:
            key = p["key"] if p else "group"
            page.goto("http://127.0.0.1:8790/population/?fixed&id=" + key)
            page.wait_for_function("!!window.sample", timeout=90000)
            stats = page.evaluate("metrics")
            assert len(stats) == (4 if p else 8)
            assert all(s["peak"] < 1 and s["radius"] < 0.1 for s in stats)
            draws = page.evaluate("sample(.65)")
            solo = page.evaluate("sample(.65,true)") if p else None
            LOG.info(
                "%s draws %s solo %s %s", key, draws, solo, stats[0] if p else stats
            )
            page.evaluate(FRAME, p)
            (OUT / (key + ".png")).write_bytes(
                base64.b64decode(page.evaluate("frame(.95,false,true)"))
            )
            for i in range(84 if p else 240):
                close = p is not None and i < 24
                proc.stdin.write(
                    base64.b64decode(
                        page.evaluate("([t,c])=>frame(t,c,false)", [i / 24, close])
                    )
                )
    if proc.returncode:
        raise subprocess.CalledProcessError(proc.returncode, command)


def main():
    logging.basicConfig(level=logging.INFO)
    OUT.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        page = browser.new_page(viewport={"width": 1120, "height": 630})
        page.on("pageerror", lambda e: LOG.error("%s", e))
        for mode in sys.argv[1:] or ["group", "cast"]:
            render(page, mode)
        browser.close()


if __name__ == "__main__":
    main()
