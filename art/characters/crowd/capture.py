"""Render synchronized baseline and optimized clips. The viewer must be running."""

import base64
import json
import logging
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[2] / "docs/art/characters/crowd"
LOG = logging.getLogger(__name__)
PEOPLE = json.loads((HERE.parent / "population/people.json").read_text())
FRAME = """([base,names,portraits])=>{
const canvas=document.createElement('canvas')
canvas.width=portraits?520:960
canvas.height=portraits?560:390
const ctx=canvas.getContext('2d')
resizeCanvas(canvas.width,canvas.height-40)
window.frame=(i)=>{
const id=portraits?Math.floor(i/30):-1
const t=portraits?(i%30)/24:i/24
const d=6.8+33.2*(.5-.5*Math.cos(t*Math.PI/3))
const {label}=sample(t,d,id,undefined,portraits)
ctx.drawImage(document.querySelector('canvas'),0,40)
ctx.fillStyle='#102736'
ctx.fillRect(0,0,canvas.width,40)
ctx.fillStyle=base?'#ffffff':'#94e6ce'
ctx.font='bold 16px sans-serif'
ctx.fillText(base?'Original   /   #420':'Optimizado',20,26)
ctx.font='15px sans-serif'
const text=portraits?names[id]+'    ·    LOD 0':d.toFixed(1)+' m     ·     '+label
ctx.fillText(text,canvas.width-20-ctx.measureText(text).width,26)
return canvas.toDataURL('image/jpeg',.96).split(',')[1]
}
}"""


def render(page, folder, base):
    page.goto("http://127.0.0.1:8790/crowd/?fixed" + ("&base" if base else ""))
    page.wait_for_function("!!window.sample", timeout=120000)
    assert page.evaluate("materialCount") == (20 if base else 2)
    for d in [6.8, 15, 40, 6.8]:
        LOG.info("%s %s %s", base, d, page.evaluate("(d)=>sample(.95,d)", d))
    for clip, count in [("group", 144), ("faces", 240)]:
        page.evaluate(FRAME, [base, [p["name"] for p in PEOPLE], clip == "faces"])
        for i in range(count):
            path = folder / f"{clip}-{base}-{i:03}.jpg"
            path.write_bytes(base64.b64decode(page.evaluate("(i)=>frame(i)", i)))
        LOG.info("%s %s ready", clip, base)


def main():
    logging.basicConfig(level=logging.INFO)
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        page = browser.new_page(viewport={"width": 960, "height": 350})
        page.on("pageerror", lambda error: LOG.error("%s", error))
        folder = Path(temp)
        for base in [False, True]:
            render(page, folder, base)
        browser.close()
        for clip, stack in [("group", "vstack"), ("faces", "hstack")]:
            cmd = ["ffmpeg", "-y", "-loglevel", "error"]
            for base in [True, False]:
                cmd += [
                    "-framerate",
                    "24",
                    "-i",
                    str(folder / f"{clip}-{base}-%03d.jpg"),
                ]
            subprocess.run(
                [
                    *cmd,
                    "-filter_complex",
                    stack,
                    "-pix_fmt",
                    "yuv420p",
                    "-crf",
                    "17",
                    "-movflags",
                    "+faststart",
                    str(OUT / f"{clip}.mp4"),
                ],
                check=True,
            )
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-loglevel",
                    "error",
                    "-ss",
                    "0.6",
                    "-i",
                    str(OUT / f"{clip}.mp4"),
                    "-frames:v",
                    "1",
                    str(OUT / f"{clip}.png"),
                ],
                check=True,
            )


if __name__ == "__main__":
    main()
