"""Reproducible, camera-matched WebGPU comparisons. Playback is editorial."""
import argparse
import json
import math
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageStat
from playwright.sync_api import sync_playwright

from films import RATE, MINT, SMALL, label, writer
from integral import TOOLS, serve

VIEWS = ['Rivera y Solano López', 'Grido y TaTa', 'Marquesinas y accesos',
         'Desde la vereda', 'More Buceo y Farmashop']
FULL = (1920, 1080)
HD = (1280, 720)


def capture(browser, root, output, renderer, motion):
    output.mkdir(parents=True, exist_ok=True)
    w, h = HD if motion else FULL
    page = browser.new_page(viewport={'width': w, 'height': h})
    page.set_default_timeout(480000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text[:500]) if m.type == "error" else None)
    page.on("requestfailed", lambda r: errors.append(r.url[:180]))
    page.goto(root + 'babylon.html?renderer=' + renderer + '&test&ssr=1', wait_until='commit')
    page.wait_for_function("window.ready||window.failed")
    if page.evaluate('window.failed'):
        raise RuntimeError(errors)
    rows = []
    ids = ['d' + str(i) for i in range(37)] if motion else ['0', '1', '2', '3', '4', 'd0', 'd18', 'd36']
    if not motion and renderer == 'integral':
        ids.append('night')
    for name in ids:
        if name.startswith('d'):
            state = page.evaluate("i=>study.frame(-1,i*520/60/36,1)", int(name[1:]))
        elif name == 'night':
            state = page.evaluate("study.option('night')")
        else:
            state = page.evaluate('i=>study.frame(i)', int(name))
        if errors or not all(state[k] for k in ('webgpu', 'ssr', 'planar')):
            raise RuntimeError(errors or state)
        page.screenshot(path=output / (name + '.jpg'), quality=96)
        rows.append({'name': name, **state})
        (output / 'frames.json').write_text(json.dumps(rows, indent=2))
        print(name, round(state['player']['distance'], 2), flush=True)
    page.close()


def picture(path, size):
    with Image.open(path) as img:
        if img.size != size or ImageStat.Stat(img.convert('L')).stddev[0] < 10:
            raise ValueError(path)
        return img.convert('RGB').resize(HD, Image.Resampling.LANCZOS)


def views(before, after, out):
    with writer(out / 'Buceo-integral-vistas-720p.mp4') as write:
        for i, title in enumerate(VIEWS):
            a, b = [picture(folder / f'{i}.jpg', FULL) for folder in (before, after)]
            for k in range(6 * RATE):
                x = round(640 * (1 + math.cos(math.pi * min(1, max(0, (k / RATE - 1.3) / 2.8)))))
                frame = b.copy()
                if x:
                    frame.paste(a.crop((0, 0, x, 720)), (0, 0))
                if 0 < x < 1280:
                    ImageDraw.Draw(frame).line((x, 0, x, 720), fill=MINT, width=3)
                if x > 228:
                    label(frame, 'Babylon v3')
                if x < 1020:
                    label(frame, 'Babylon integral', right=True)
                label(frame, f'0{i+1}    /    {title}    ·    WebGPU', y=654, font=SMALL)
                write(frame)


def track(folder):
    rows = json.loads((folder / 'frames.json').read_text())
    return [(folder / (r['name'] + '.jpg'), r) for r in rows if r['name'].startswith('d')]


def ride(before, after, out):
    a, b = track(before), track(after)
    if len(a) != 37 or len(b) != 37:
        raise ValueError('Expected two 37-frame runs')
    for (_, ref), (_, new) in zip(a, b):
        if any(abs(ref['player'][k]-new['player'][k]) > .01 for k in ('x', 'y', 'heading', 'distance')):
            raise ValueError('Unmatched trajectory')
    if b[-1][1]['player']['distance'] < 118:
        raise ValueError('Route ended before Verdi')
    with writer(out / 'Buceo-integral-marcha-720p.mp4') as write:
        for items, title in [(a, 'Babylon v3'), (b, 'Babylon integral')]:
            for i, (file, row) in enumerate(items):
                im = picture(file, HD)
                label(im, title)
                label(im, f"{row['cars']} autos y {row['people']} peatones en el sector", right=True, font=SMALL)
                label(im, 'Rivera → Solano López → Verdi    /    Capturas por pasos', y=656, font=SMALL)
                label(im, f"{row['player']['distance']:.0f} m", y=656, right=True)
                write(im, 24 if i in (0, 36) else 6)
        for i, ((left, ref), (right, _)) in enumerate(zip(a, b)):
            im = Image.new('RGB', HD)
            for j, path in enumerate((left, right)):
                im.paste(picture(path, HD).crop((0, 215, 1280, 575)), (0, 360*j))
            ImageDraw.Draw(im).line((0, 360, 1280, 360), fill=MINT, width=2)
            label(im, 'v3')
            label(im, 'Integral', y=380)
            label(im, f"Mismo recorrido    /    {ref['player']['distance']:.0f} m", right=True)
            write(im, 24 if i in (0, 36) else 8)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('out', type=Path)
    parser.add_argument('--encode-only', action='store_true')
    args = parser.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    if not args.encode_only:
        with serve(TOOLS.parent / 'public') as url, sync_playwright() as pw:
            chrome = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=[
                '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
                '--enable-features=Vulkan', '--use-vulkan=swiftshader',
            ])
            for mode in ('v3', 'integral'):
                for moving in (False, True):
                    capture(chrome, url, args.out / (mode + ('-drive' if moving else '')), mode, moving)
            chrome.close()
    views(args.out / 'v3', args.out / 'integral', args.out)
    ride(args.out / 'v3-drive', args.out / 'integral-drive', args.out)
