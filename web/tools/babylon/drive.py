"""Capture real WebGPU frames for the animated Buceo pilot. No FPS estimates."""
import argparse
import json
import os
from pathlib import Path
import sys
from io import BytesIO

from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
from visual import serve


def review(page, root, out, steps, level):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text[:400]) if m.type == "error" else None)
    page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if not r.ok else None)
    page.on("requestfailed", lambda r: errors.append(r.url[:160]))
    page.set_default_timeout(280000)
    page.goto(root + 'babylon.html?renderer=v3&test', wait_until="commit")
    page.wait_for_function("window.ready || window.failed")
    if page.evaluate("window.failed"):
        raise RuntimeError(errors)
    rows = []

    def capture(name, data):
        if errors:
            raise RuntimeError(errors)
        if not (data['webgpu'] and data['ssr'] and data['planar'] and
                data['activeTiles'] < data['tiles'] and data['facades']['openings'] > 0):
            raise RuntimeError(data)
        print(name, round(data['player']['distance'], 2), data['cars'], data['people'], flush=True)
        image = page.screenshot(type='jpeg', quality=96)
        with Image.open(BytesIO(image)) as im:
            if im.size != (1280, 720) or ImageStat.Stat(im.convert("L")).stddev[0] < 12:
                raise RuntimeError(name)
        (out / (name + '.jpg')).write_bytes(image)
        rows.append({'name': name, **data})
        (out / 'frames.json').write_text(json.dumps(rows, indent=2))

    capture('start', page.evaluate('study.stats()'))
    if level == 1:
        for i in (range(5) if steps else (0, 4)):
            capture(f'view-{i}', page.evaluate('i=>study.frame(i)', i))
    count = steps or 3
    for i in range(count):
        seconds = (520 / 60) * i / (count - 1)
        data = page.evaluate('args=>study.frame(-1,...args)', [seconds, level])
        capture(f'drive-{i:03}', data)
    if rows[-1]['player']['distance'] < 106 or rows[-1]['player']['y'] > 130:
        raise RuntimeError("The route did not reach Verdi")
    if not steps:
        for load in (0, 2):
            stats = page.evaluate('level=>study.load(level)', load)
            if stats['level'] != load or stats['cars'] != [4, 8, 14][load] or errors:
                raise RuntimeError(errors or stats)
    page.evaluate('study.frame(-1,0)')
    page.keyboard.down('w')
    moved = page.evaluate('study.keyframe(.65)')
    page.keyboard.up('w')
    if moved['player']['speed'] < 1:
        raise RuntimeError('Keyboard accelerator failed')
    page.keyboard.press('r')
    if abs(page.evaluate('study.stats().player.speed')) > .001 or errors:
        raise RuntimeError(errors or "Reset failed")


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('out', type=Path)
    parser.add_argument('--steps', type=int, default=0)
    parser.add_argument('--level', type=int, choices=[0, 1, 2], default=1)
    args = parser.parse_args()
    if args.steps < 0 or args.steps == 1:
        parser.error("Use 0 or at least 2 steps")
    args.out.mkdir(parents=True, exist_ok=True)
    with serve(TOOLS.parent / 'public') as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"), args=[
            "--enable-unsafe-webgpu", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--enable-features=Vulkan", "--use-vulkan=swiftshader",
        ])
        review(browser.new_page(viewport={'width': 1280, 'height': 720}), url,
               args.out, args.steps, args.level)
        browser.close()
