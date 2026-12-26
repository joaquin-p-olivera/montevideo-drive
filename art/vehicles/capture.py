"""Run with serve.sh listening locally. Write the review matrix and arc."""

import base64
import json
import logging
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[2] / "docs/art/vehicles"


def main():
    logging.basicConfig(level=logging.INFO)
    shots = {
        f"{kind}-{d}": f"{kind}&d={d}"
        for kind in ["taxi", "civil"]
        for d in [3, 15, 40]
    }
    shots.update(
        front="d=6&angle=-.69",
        rear="civil&d=6&angle=-2.36",
        group="group&d=15",
        row="row&angle=-1.57&d=105",
        flat="row&angle=-1.57&d=105&flat",
        bare="row&angle=-1.57&d=105&flat&bare",
        turn="d=8&angle=-1.09",
    )
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        results = {
            "chromium": browser.version,
            "viewport": page.viewport_size,
            "shots": {},
        }
        for name, args in shots.items():
            page.goto("http://127.0.0.1:8766/?capture&" + args)
            page.wait_for_function("window.review?.frames>=4", timeout=90000)
            stats = page.evaluate("window.review")
            results["shots"][name] = {"query": args, "draws": stats["draws"]}
            logging.info("%s %s", name, stats)
            if name not in ("bare", "flat", "turn"):
                page.screenshot(path=OUT / (name + ".jpg"), quality=94)
        results["renderer"] = stats["renderer"]
        results["webgl"] = stats["version"]
        (OUT / "review.json").write_text(json.dumps(results, indent=2) + "\n")
        frames = []
        for i in range(49):
            data = page.evaluate("d=>window.setDistance(d)", (i - 24) / 16)
            frames.append(base64.b64decode(data.split(",")[1]))
        subprocess.run(
            [
                "ffmpeg",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "image2pipe",
                "-framerate",
                "16",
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
                OUT / "turn.mp4",
            ],
            input=b"".join(frames),
            check=True,
        )
        browser.close()


if __name__ == "__main__":
    main()
