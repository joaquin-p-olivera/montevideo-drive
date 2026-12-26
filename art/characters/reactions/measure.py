"""Sample deformed bodies against conservative vehicle boxes at 10 Hz."""

import json
import math
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[3] / "docs/art/characters/reactions"
OUT.mkdir(parents=True, exist_ok=True)


def gap(a, b):
    return math.hypot(*(max(a[0][i] - b[1][i], b[0][i] - a[1][i], 0) for i in (0, 2)))


with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    page = browser.new_page(viewport={"width": 240, "height": 135})
    page.goto("http://127.0.0.1:8791/characters/reactions/?fixed")
    page.wait_for_function("!!window.bounds", timeout=120000)
    values = {}
    for name, start, end, ids in [
        ("sedan", 5, 18, [7, 1]),
        ("pass", 19, 25, [0, 5, 6, 4]),
        ("bus", 36.5, 45, [2, 3, 4]),
    ]:
        frames = page.evaluate(
            """([start,end,ids])=>Array.from({length:Math.round(10*(end-start))+1},(_,i)=>bounds(start+i/10,ids))""",
            [start, end, ids],
        )
        gaps = []
        floor = []
        for i, frame in enumerate(frames):
            floor.extend(a[0][1] for a in frame)
            for j, a in enumerate(frame):
                gaps.extend(gap(a, b) for b in frame[:j])
                if name == "sedan":
                    # Include the last braking metres before the final stop.
                    x = 1.12 - 3.84 * max(0, (6.4 - start - i / 10) / 1.6) ** 2
                    gaps.append(gap(a, [[x - 2.3, 0, 3.32], [x + 2.3, 1.48, 5.48]]))
                if name == "bus":
                    gaps.append(gap(a, [[-7.2, 0, 3.22], [2.74, 3.1, 6.04]]))
        values[name] = {
            "samples": len(frames),
            "minGap": round(min(gaps), 4),
            "minHeight": round(min(floor), 4),
            "maxHeight": round(max(floor), 4),
        }
        print(name, values[name], flush=True)
    (OUT / "clearance.json").write_text(json.dumps(values, indent=2) + "\n")
    browser.close()
