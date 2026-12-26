"""Measure occupied space in metres and capture the mate at three camera radii."""

import base64
import json
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[3] / "docs/art/characters/life"
OUT.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    page = browser.new_page(viewport={"width": 800, "height": 450})
    page.goto("http://127.0.0.1:8790/characters/life/?fixed")
    page.wait_for_function("!!window.measure", timeout=120000)
    page.add_style_tag(content="header,footer{display:none}")
    page.evaluate('window.dispatchEvent(new Event("resize"))')
    for radius, expected in [(3, 499), (15, 150), (40, 0)]:
        triangles, jpeg = page.evaluate(
            """r=>[sample('mate',3,true,r).triangles,document.querySelector('canvas').toDataURL('image/jpeg',.95).split(',')[1]]""",
            radius,
        )
        assert triangles == expected
        (OUT / f"mate-{radius}m.jpg").write_bytes(base64.b64decode(jpeg))
    page.set_viewport_size({"width": 160, "height": 90})
    result = {}
    for key in ("stop", "mate", "bags", "watch"):
        duration = page.evaluate("key=>shots[key][1]", key)
        samples = [
            page.evaluate("args=>measure(...args)", [key, i / 5])
            for i in range(duration * 5 + 1)
        ]
        lo = [min(s["min"][j] for s in samples) for j in range(3)]
        hi = [max(s["max"][j] for s in samples) for j in range(3)]
        result[key] = [
            round(hi[0] - lo[0] + 0.2, 3),
            round(hi[2] - lo[2], 3),
            round(hi[1], 3),
            round(lo[1], 3),
        ]
        print(key, result[key], flush=True)
    (OUT / "envelopes.json").write_text(json.dumps(result, indent=2) + "\n")
    browser.close()
