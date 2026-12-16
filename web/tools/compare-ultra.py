"""Compare S14's desktop Ultra frames, optionally sampling the real game loop.

Run from web after npm run build. Set CHROMIUM to a local Chromium if needed.
python3 tools/compare-ultra.py /tmp/ultra --software --seconds 30
"""
import argparse
from base64 import b64decode
from contextlib import contextmanager
import hashlib
from io import BytesIO
import json
import math
import os
from pathlib import Path
from urllib.parse import urlencode

from PIL import Image, ImageChops, ImageStat
from visual import CAMERAS, serve, sync_playwright

VARIANTS = {'seaReuse': 0, 'aoHalf': 1, 'terrainLod': 1}
SEED = """let seed=42;
Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);"""

# A single fixed simulation step per pose. Read the game canvas only, excluding
# the diagnostics HUD. The total also includes passes outside the composer.
SNAPSHOT = """eye => {
    app.eye(...eye);
    const canvas = document.querySelector('#app canvas');
    const {calls, triangles} = app.info();
    const passes = app.timings().cpu?.passes;
    const terrain = window.__scene.getObjectByName('terrain');
    if (!passes || !calls || !triangles || canvas.getContext('webgl2').isContextLost())
        throw Error('Missing render counters or WebGL context');
    return {eye, calls, triangles, passes:{calls:passes.calls, triangles:passes.triangles},
        terrainTriangles:terrain.geometry.drawRange.count / 3,
        png:canvas.toDataURL('image/png').split(',')[1]};
}"""

# Three increments render.frame for each pass. Count at most one new submission
# per browser animation tick. Do not infer GPU time from these intervals.
OBSERVE = """ms => new Promise((resolve, reject) => {
    const samples = [];
    let frame = app.info().frame, start;
    const tick = now => {
        if (document.hidden || document.documentElement.dataset.mode !== 'car')
            return reject(Error('Game was interrupted'));
        start ??= now;
        const current = app.info().frame;
        if (current !== frame) {
            frame = current;
            samples.push([now-start, app.timings().width]);
        }
        if (now-start >= ms) return resolve(samples);
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
})"""


def poses():
    # Keep the first step after a jump and the following two small movements.
    for camera, dx, dy in [('tata', .4, -.5), ('orilla', .4, 0)]:
        x, y, z, a, b, c = CAMERAS[camera]
        for i in range(3):
            yield f'{camera}-{i}', [x+i*dx, y+i*dy, z, a+i*dx, b+i*dy, c]


@contextmanager
def game(browser, url, width, query):
    page = browser.new_page(viewport=dict(width=width, height=round(width*9/16)),
                            screen=dict(width=1920, height=1080), device_scale_factor=1)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
    page.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status >= 400 else None)
    page.set_default_timeout(240000)
    page.add_init_script(SEED)
    try:
        page.goto(url + '?' + urlencode(query), wait_until='commit')
        page.wait_for_function("window.appReady && document.documentElement.dataset.trafficSim !== 'loading'")
        page.wait_for_load_state('networkidle')
        if page.locator('html').get_attribute('data-quality') != 'ultra':
            raise RuntimeError('Expected desktop Ultra')
        yield page
        if errors:
            raise RuntimeError(errors)
    finally:
        page.close()


def compare(base, image, output):
    diff = ImageChops.difference(base, image)
    diff.point(lambda n: min(255, n*4)).save(output)
    r, g, b = diff.split()
    maximum = ImageChops.lighter(ImageChops.lighter(r, g), b)
    histogram = maximum.histogram()
    return dict(mae=sum(ImageStat.Stat(diff).mean)/3, changed=sum(histogram[13:]),
                changedAny=sum(histogram[1:]), peak=maximum.getextrema()[1])


def capture(browser, url, args, name):
    query = dict(test=1, stats=1, quality='ultra', hour=12, weather='clear', traffic=12, people=160)
    expected = dict(seaReuse=True, aoHalf=False, terrainLod=False)
    if name != 'base':
        query[name] = VARIANTS[name]
        expected[name] = bool(VARIANTS[name])
    frames = {}
    with game(browser, url, args.width, query) as page:
        flags = page.evaluate('app.variants()')
        if any(flags.get(key) != value for key, value in expected.items()):
            raise RuntimeError(f'Expected {expected}, got {flags}')
        for pose, eye in poses():
            row = page.evaluate(SNAPSHOT, eye)
            image = Image.open(BytesIO(b64decode(row.pop('png')))).convert('RGB')
            if image.size != (args.width, round(args.width*9/16)) or max(ImageStat.Stat(image).stddev) < 2:
                raise RuntimeError(f'Invalid image for {name} {pose}')
            image.save(args.output / f'{name}-{pose}.png')
            if name != 'base':
                with Image.open(args.output / f'base-{pose}.png') as base:
                    row['difference'] = compare(base, image, args.output / f'diff-{name}-{pose}.png')
            frames[pose] = row
            print(name, pose, row['calls'], row['triangles'], row.get('difference', ''), flush=True)
    return dict(query=query, flags=flags, frames=frames)


def summarize(samples):
    if len(samples) < 2:
        raise RuntimeError('Too few rendered frames during the live drive')
    times, widths = zip(*samples)
    gaps = sorted(b-a for a, b in zip(times, times[1:]))
    seconds = (times[-1]-times[0])/1000
    return dict(seconds=seconds, intervals=len(gaps), fps=len(gaps)/seconds,
                p95Ms=gaps[math.ceil(.95*len(gaps))-1], maxMs=gaps[-1],
                stalls70=sum(ms >= 70 for ms in gaps), minWidth=min(widths), maxWidth=max(widths),
                withinCap=len(gaps) <= 30*seconds+1)


def drive(browser, url, args):
    # Old bookmarks must not restore other graphics tiers or a higher cap.
    query = dict(hour=12, weather='clear', fps=60, quality='low')
    with game(browser, url, args.width, query) as page:
        limit = page.locator('html').get_attribute('data-fps-limit')
        if (limit != '30' or
                page.locator('#fps-limit:visible, #quality:visible').count()):
            raise RuntimeError('Expected a fixed 30 FPS cap with no display selectors')
        page.click('#play')
        page.keyboard.press('c')
        page.wait_for_function("document.documentElement.dataset.mode === 'car'")
        page.keyboard.down('w')
        try:
            samples = page.evaluate(OBSERVE, args.seconds * 1000)
        finally:
            page.keyboard.up('w')
        return dict(query=query, quality='ultra', limit=int(limit), summary=summarize(samples), samples=samples)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--public', type=Path, default=Path('public'))
    parser.add_argument('--width', type=int, default=800)
    parser.add_argument('--variants', choices=VARIANTS, nargs='*', default=list(VARIANTS))
    parser.add_argument('--seconds', type=int, default=0, help='Optional live drive without test hooks')
    parser.add_argument('--live-only', action='store_true', help='Skip the photo comparisons')
    parser.add_argument('--software', action='store_true')
    args = parser.parse_args()
    if args.live_only and not args.seconds:
        parser.error('--live-only requires --seconds')
    if args.width < 320 or args.seconds < 0:
        parser.error('Need --width >= 320 and --seconds >= 0')
    args.output.mkdir(parents=True, exist_ok=True)
    app = args.public / 'app.js'
    digest = hashlib.sha256(app.read_bytes()).hexdigest()
    with serve(args.public.resolve()) as url, sync_playwright() as pw:
        flags = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] if args.software else []
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=flags)
        report = dict(chromium=browser.version, softwareRequested=args.software,
                      width=args.width, bundleSha256=digest, variants={})
        try:
            if not args.live_only:
                for name in ['base', *args.variants]:
                    report['variants'][name] = capture(browser, url, args, name)
            if args.seconds:
                report['drive'] = drive(browser, url, args)
                print(report['drive']['summary'])
                if not report['drive']['summary']['withinCap']:
                    raise RuntimeError('Live drive exceeded the 30 FPS cap')
            if hashlib.sha256(app.read_bytes()).hexdigest() != digest:
                raise RuntimeError('Build changed during comparison')
        finally:
            (args.output / 'metrics.json').write_text(json.dumps(report, indent=2))
            browser.close()


if __name__ == '__main__':
    main()
