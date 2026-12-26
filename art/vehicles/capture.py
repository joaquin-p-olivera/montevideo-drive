"""Run with serve.sh listening locally. Write the review matrix and arc."""

import base64
import json
import logging
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[2] / "docs/art/vehicles"


def movie(page, name):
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
            OUT / (name + ".mp4"),
        ],
        input=b"".join(frames),
        check=True,
    )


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
        portrait="street&portrait&d=7&angle=-.92",
        profile="profile&d=6",
        reference="catalog&reference&lod=0",
        catalog="catalog&d=13.5&lod=0&angle=-.90",
        detail="d=6.7&portrait&angle=-.49",
        tail="d=6.7&portrait&angle=-2.57",
        evening="street&evening&portrait&d=7&angle=-.74",
        street="street&d=6&angle=-.69",
        quarter="street&d=6&angle=-2.36&civil",
        opposite="street&d=6&angle=1",
        turn="d=8&angle=-1.09",
        chase="street&chase&d=7&angle=-3.14159",
    )
    baseline = os.environ.get("BASELINE")
    if baseline:
        shots = {
            name: shots[name]
            for name in (
                "street",
                "quarter",
                "chase",
                "profile",
                "detail",
                "tail",
                "catalog",
                "reference",
            )
        }
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        if baseline:
            for variant in ("civil", "taxi"):
                file = variant + "-0.glb"
                data = subprocess.check_output(
                    ["git", "show", baseline + ":art/vehicles/" + file], cwd=OUT
                )
                page.route(
                    "**/" + file,
                    lambda route, request, content=data: route.fulfill(
                        body=content, content_type="model/gltf-binary"
                    ),
                )
        results = {
            "chromium": browser.version,
            "viewport": page.viewport_size,
            "shots": {},
        }
        for name, args in shots.items():
            page.goto(
                "http://127.0.0.1:"
                + os.environ.get("PORT", "8766")
                + "/?capture&"
                + args
            )
            page.wait_for_function("window.review?.frames>=4", timeout=90000)
            stats = page.evaluate("window.review")
            results["shots"][name] = {"query": args, "draws": stats["draws"]}
            logging.info("%s %s", name, stats)
            if baseline:
                page.screenshot(path=OUT / ("before-" + name + ".jpg"), quality=94)
                continue
            if name not in ("bare", "flat", "turn"):
                page.screenshot(path=OUT / (name + ".jpg"), quality=94)
            if name in ("turn", "chase"):
                movie(page, name)
        if baseline:
            browser.close()
            return
        results["renderer"] = stats["renderer"]
        results["webgl"] = stats["version"]
        (OUT / "review.json").write_text(json.dumps(results, indent=2) + "\n")
        browser.close()


if __name__ == "__main__":
    main()
