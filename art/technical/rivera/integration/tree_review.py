"""Matched TA-2 views of the Play district, including the production GT camera."""

import csv
import json
import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from .dry_ground import d, r, serve, sync_playwright

views = {
    "tipa": d(1, 2.2, 21.25) + [-203.27, 121.72, 26.3],
    "fork": d(8, 1.1, 21.5) + [-203.27, 121.72, 24.65],
    "tipa-root": d(10.35, -1.1, 21.18) + [-203.27, 121.72, 20.72],
    "ash": [-96.4, 183.2, 16.8, -82.1, 190, 20.2],
    "base": [-129.5, 178.25, 17.08, -127.58, 176.04, 16.5],
    "crown": [-139.6, 172.8, 18.2, -142.8, 165.3, 23.7],
    "avenue": [-149, 182, 18.1, -129, 178, 20.8],
}


def capture(root, out):
    out.mkdir(parents=True, exist_ok=True)
    with serve(root / "public") as host, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"),
            args=[
                "--enable-unsafe-webgpu",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--enable-features=Vulkan",
                "--use-vulkan=swiftshader",
            ],
        )
        p = browser.new_page(viewport={"width": 480, "height": 270})
        p.set_default_timeout(480000)
        p.on("pageerror", lambda e: print(e))
        p.on("console", lambda m: print(m.text[:300]) if m.type == "error" else None)
        p.on("response", lambda a: print(a.status, a.url) if "tree-" in a.url else None)
        night = os.getenv("NIGHT") == "1"
        hour = 23 if night else 12
        p.goto(
            host
            + f"play.html?test=1&renderer=webgpu&quality=high&vehicle=gt&hour={hour}&weather=clear&exposure=fixed&fps=30",
            wait_until="commit",
        )
        p.wait_for_function("window.ready||window.failed")
        assert not p.evaluate("!!window.failed")
        p.locator("#start").click()
        p.set_viewport_size({"width": 1280, "height": 720})
        p.evaluate("window.dispatchEvent(new Event('resize'))")

        def snap(name, state):
            assert state["webgpu"]
            p.screenshot(path=out / (name + ".jpg"), quality=95)
            (out / (name + ".json")).write_text(
                json.dumps([state, p.evaluate("study.work()")])
            )
            print(name)

        if night:
            p.add_style_tag(content="body>*:not(#world){display:none!important}")
            for name, view in [
                ("night-tree", views["fork"]),
                ("night-crown", views["crown"]),
                ("night-palm", [32, -36, 13.5, 34, -22.97, 22]),
            ]:
                start = {"x": view[0], "y": view[1], "heading": 0}
                p.evaluate("a=>study.frame(-1,0,1,a)", start)
                snap(name, p.evaluate("a=>study.view(a)", view))
            browser.close()
            return
        route = os.getenv("ROUTE")
        if route:
            positions = {"rivera": r(-40, 1.45, 0.559), "crossing": d(4.3, 0.6, -1.02)}
            pose = dict(zip(("x", "y", "heading"), positions[route]))
            p.evaluate("a=>study.frame(-1,0,1,a)", pose)
            p.evaluate("study.settle()")
            # Advance the live car before capturing to avoid a stale first pose.
            p.keyboard.down("w")
            p.evaluate("()=>{for(let i=0;i<30;i++)study.tick(1/60)}")
            p.evaluate("study.keyframe(1/60)")
            snap(route, p.evaluate("study.keyframe(1/60)"))
            browser.close()
            return
        for name, pose in [
            ("gt-rivera", r(-40, 1.45, 0.559)),
            ("gt-donizetti", d(4.3, 0.6, -1.02)),
        ]:
            start = dict(zip(("x", "y", "heading"), pose))
            state = p.evaluate("a=>study.frame(-1,0,1,a)", start)
            if name == "gt-rivera":
                snap(name, state)
        p.add_style_tag(content="body>*:not(#world){display:none!important}")
        for name, view in views.items():
            snap(name, p.evaluate("a=>study.view(a)", view))
        browser.close()


def compare(before, after, out):
    """Pair unmodified Play frames, keeping labels outside the viewport."""
    names = {
        "rivera": "Rivera · GT",
        "crossing": "Donizetti · GT",
        "tipa": "Donizetti · tipa 172",
        "fork": "Tipa · bifurcación",
        "tipa-root": "Tipa · vereda",
        "ash": "Rivera · fresnos 273 y 297",
        "base": "Rivera · base y vereda",
        "crown": "Rivera · copa",
        "avenue": "Rivera · aproximación",
        "night-tree": "Donizetti · tipa · 23 h",
        "night-crown": "Rivera · copa · 23 h",
        "night-palm": "Control de palmeras · 23 h",
    }
    out.mkdir(parents=True, exist_ok=True)
    font = ImageFont.truetype("DejaVuSans-Bold.ttf", 24)
    rows = []
    for key, title in names.items():
        plate = Image.new("RGB", (2564, 780), "#14212b")
        draw = ImageDraw.Draw(plate)
        for i, folder in enumerate((before, after)):
            state, work = json.loads((folder / f"{key}.json").read_text())
            assert state["webgpu"] and state["width"] == 1280
            with Image.open(folder / f"{key}.jpg") as shot:
                assert shot.size == (1280, 720)
                x = 1284 * i
                plate.paste(shot, (x, 60))
            draw.text(
                (x + 22, 14),
                ("ANTES   /   cbb49ae", "DESPUÉS   /   TA-2")[i],
                fill=("#c8d2dc", "#ffd077")[i],
                font=font,
            )
            draw.text((x + 1250, 14), title, anchor="ra", font=font)
            kit = state["fitted"]
            rows.append(
                [
                    key,
                    ("main", "TA-2")[i],
                    work["calls"],
                    work["activeIndices"] // 3,
                    state["textures"],
                    work["residentBytes"],
                    kit["sites"],
                    kit["residentTriangles"],
                    state["riveraModels"]["activeTrees"],
                ]
            )
        plate.save(out / f"{key}.jpg", quality=92, optimize=True)
    with (out / "views.csv").open("w") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(
            [
                "view",
                "build",
                "calls",
                "activeTriangles",
                "textures",
                "residentBytes",
                "kitSites",
                "kitResidentTriangles",
                "activeStreetTrees",
            ]
        )
        writer.writerows(rows)


if __name__ == "__main__":
    if sys.argv[1] == "--compare":
        compare(*map(Path, sys.argv[2:]))
    else:
        capture(*map(Path, sys.argv[1:]))
