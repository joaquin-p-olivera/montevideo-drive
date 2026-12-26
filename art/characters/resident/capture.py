"""Record the local viewer at fixed simulation times. Run after starting the HTTP server."""

import base64
import logging
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from playwright.sync_api import sync_playwright

LOG = logging.getLogger(__name__)
OUT = Path(__file__).resolve().parents[3] / "docs/art/characters/resident"
VIEWS = {
    "looks": (0.65, 138, "Cuadros · Puerto · Arena · Marinera"),
    "walk": (0.4, 96, "Marcha  /  1,65 m/s"),
    "curb": (3.3, 150, "Espera y salida  /  1,20 m/s"),
}


def verify(page):
    for speed in [1, 1.2, 1.65]:
        data = np.asarray(
            page.evaluate("(speed)=>window.contacts(speed,2.5,360)", speed)
        )
        assert np.isfinite(data).all()
        # Exclude the waiting interval and the initial 30 cm for steady-state metrics.
        steady = data[151 + round(36 / speed) :]
        means = 1000 * np.abs(steady[:, [3, 4, 6, 7]]).mean(0)
        peaks = 1000 * np.abs(steady[:, [3, 4, 6, 7]]).max(0)
        LOG.info(
            "%.2f m/s, cycle %.6f m, steady mm per tick (source X/Z, adjusted X/Z) mean %s peak %s",
            speed,
            data[0, 8],
            means,
            peaks,
        )
        assert np.all(means[2:] < means[:2])
        assert np.max(np.abs(data[:, :2])) < 0.11
        assert np.max(np.abs(data[:, 5])) < 0.01


def capture(page, view):
    key, frames, label = VIEWS[view]
    page.goto("http://127.0.0.1:8790/resident/?fixed&view=" + view)
    page.wait_for_function("!!window.sample", timeout=60000)
    if view == "curb":
        verify(page)
    LOG.info("%s %s", view, page.evaluate("(t)=>window.sample(t)", key))
    page.screenshot(path=OUT / (view + ".png"))
    page.evaluate(
        """(label)=>{
  const out=document.createElement('canvas');out.width=1120;out.height=630;
  const c=out.getContext('2d');
  window.frame=(t)=>{
    sample(t);c.drawImage(document.querySelector('canvas'),0,0);
    c.fillStyle='#112633';c.fillRect(0,0,1120,43);if(label.startsWith('Cuadros')){
    c.font='bold 16px sans-serif';c.fillStyle='#ecf1ee';
    label.split(' · ').forEach((item,i)=>c.fillText(item,22+280*i,28));
    }else{c.fillRect(559,43,2,587);
    c.fillStyle='#f2f3f4';c.font='bold 16px sans-serif';c.fillText('Rocketbox   /   Base',22,28);
    c.fillStyle='#94e6ce';c.fillText('P3D   /   Ajuste',582,28);
    c.fillStyle='#ffffff';c.font='15px sans-serif';c.fillText(label,1098-c.measureText(label).width,28);}
    return out.toDataURL('image/jpeg',.96).split(',')[1];
  }}""",
        label,
    )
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
        "17",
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
