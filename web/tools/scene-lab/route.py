"""Matched Ultra flythroughs. Run from web with PYTHONPATH=tools."""
import argparse
import base64
import json
import os
from pathlib import Path

from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright
from visual import serve

# Eye and target in local x, y, metres above the same terrain.
ROUTES = {
    'rivera': (16, 'clear', [-120, 182.4, 1.72, -106, 187, 1.95],
               [-112, 185.7, 1.72, -100, 187, 2.1]),
    'north': (13, 'clear', [-77, 175, 1.75, -87, 188, 4.5],
              [-83, 183, 1.75, -94, 196, 4.5]),
    'more': (17, 'wet', [-99, 194, 1.7, -105, 182, 2.15],
             [-94, 197, 1.7, -103, 180, 2.15]),
}


def capture(url, pw, args):
    hour, weather, start, end = ROUTES[args.route]
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
        args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 1280, 'height': 720})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error'
            or 'reverting to lower detail' in m.text or 'retrying uncompressed' in m.text else None)
    page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.on('requestfailed', lambda r: errors.append((r.url, r.failure)))
    page.set_default_timeout(420000)
    page.add_init_script("""let seedVisual=42;
        Math.random=()=>((seedVisual=(Math.imul(1664525,seedVisual)+1013904223)>>>0)/4294967296);""")
    page.goto(url+'escena.html?test=1&season=summer&traffic=12&people=15'
              f'&hour={hour}&weather={weather}&baseline={int(args.version == "base")}', wait_until='commit')
    page.wait_for_function('window.appReady===true')
    page.wait_for_load_state('networkidle')
    assert page.evaluate('document.documentElement.dataset.quality') == 'ultra'
    assert page.evaluate('document.documentElement.dataset.sceneStudy') == args.version
    out = args.output / args.route
    out.mkdir(parents=True, exist_ok=True)
    frames = []
    for i in range(args.frames):
        pose = [a+(b-a)*i/(args.frames-1) for a, b in zip(start, end)]
        camera, render, data = page.evaluate("""pose=>{
            sceneFrame(...pose);
            return [sceneCamera(),app.info(),document.querySelector('#app canvas').toDataURL()];
        }""", pose)
        assert not errors, errors[:2]
        path = out / f'{i:04}.png'
        path.write_bytes(base64.b64decode(data.split(',')[1]))
        with Image.open(path) as image:
            assert image.size == (1280, 720) and ImageStat.Stat(image.convert('L')).stddev[0] > 5
        assert render['calls'] > 20
        frames.append(dict(camera=camera, pose=pose, render=render))
        print(args.route, i, camera, render, flush=True)
    browser.close()
    (out/'frames.json').write_text(json.dumps(dict(fps=10, width=1280, hour=hour, weather=weather,
        frames=frames, flags=args.version), indent=2)+'\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    parser.add_argument('route', choices=ROUTES)
    parser.add_argument('version', choices=['base', 'head'])
    parser.add_argument('--frames', type=int, default=20)
    opts = parser.parse_args()
    assert opts.frames > 1
    with serve(Path('public').resolve()) as base, sync_playwright() as playwright:
        capture(base, playwright, opts)
