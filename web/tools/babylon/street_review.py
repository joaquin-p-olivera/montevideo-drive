"""Capture deterministic Ultra stills from the playable client, including sector counts."""
import argparse
import json
import os
from pathlib import Path

from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright

from migration import STILLS, WEB, serve

# Same municipal camera and fixed simulation clock on both revisions.
VIEWS = {
    'donizetti': ((-202.76,114.33,23.33,-181,79,22.45),12,'clear'),
    'espinosa': ((-109.79,78.11,23.22,-131,112,20.2),12,'clear'),
    'approach': ((-233,-208,22.12,-212,-176,22.47),12,'clear'),
    'splitter': ((-219,-205,42,-214,-181,20),12,'clear'),
    'bluff': ((-188,-163,22.68,-148,-139,19.65),12,'clear'),
    'display': ((-105, 190, 17, -102, 182.5, 16.65), 16, 'clear'),
    'roofs': ((-109, 217, 43, -64, 152, 20), 12, 'clear'),
    'fork': ((-18, -80, 22, -90, -115, 7), 12, 'clear'),
    'split': ((-322, -349, 21, -287, -269, 6), 12, 'clear'),
    'pereyra': ((-202, -194, 29, -254, -126, 14), 12, 'clear'),
    'batlle': ((-373, -3, 40, -429, 65, 15), 12, 'clear'),
    'rivera': (STILLS['rivera'], 12, 'wet'),
    'more': (STILLS['more'], 16, 'clear'),
    'shops': ((-94, 188, 17.2, -91, 175, 17.9), 16, 'clear'),
    'verdi': (STILLS['verdi'], 16, 'clear'),
    'solano': (STILLS['solano'], 16, 'clear'),
    'rambla': (STILLS['rambla'], 16, 'clear'),
    'night': (STILLS['verdi'], 22, 'wet'),
    'counter': ((-107.05, 182.45, 16.88, -101.35, 182.3, 16.94), 16, 'clear'),
    'passing': ((-116.2, 186.75, 16.8, -106.5, 179.7, 17.32), 16, 'clear'),
    'entrance': ((-110.7, 181.6, 16.94, -109.28, 177.02, 17.13), 16, 'clear'),
    'solanoSide': ((-99.65, 193.16, 16.7, -95.5, 182.5, 17.48), 16, 'clear'),
    'quarter': ((-117.85, 188.72, 16.02, -112.5, 187.55, 15.76), 16, 'wet'),
    'grido': ((-115, 193, 18.6, -106, 180, 17.8), 12, 'wet'),
    'drive': ((-121.4, 182.1, 17.7, -98, 196, 16.8), 12, 'wet'),
    'sunset': ((-121.4, 182.1, 17.7, -98, 196, 16.8), 19.25, 'wet'),
    'avenue': ((-119, 181, 17.1, -107, 183.5, 17.4), 18, 'wet'),
}


def review(browser, root, folder, backend, views, trial=False, frontage=False):
    page = browser.new_page(viewport={'width': 1920, 'height': 1080})
    page.set_default_timeout(720000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda msg: errors.append(msg.text[:1200]) if msg.type == 'error' else None)
    page.on('response', lambda res: errors.append(res.url) if res.status >= 400 else None)
    variant = '&rivera=studio&vehicle=gt' if trial else ''
    if frontage:
        variant += '&frontage=1'
    page.goto(root + 'play.html?test=1&quality=ultra&hour=12&weather=wet&renderer=' + backend + variant,
              wait_until='commit')
    page.wait_for_function('window.ready || window.failed')
    if errors or page.evaluate('!!window.failed'):
        raise RuntimeError(errors)
    page.add_style_tag(content='body>*:not(#world){display:none!important}')
    folder.mkdir(parents=True, exist_ok=True)
    for name in views:
        pose, hour, weather = VIEWS[name]
        state = page.evaluate("""async ([pose, hour, weather]) => {
            for (const [id, value, event] of [['weather', weather, 'change'], ['hour', hour*60, 'input']]) {
                const control = document.getElementById(id);
                if (control.value !== String(value)) {
                    control.value = value;
                    control.dispatchEvent(new Event(event));
                }
            }
            return study.view(pose);
        }""", [pose, hour, weather])
        net = state['network']
        if (state['webgpu'] != (backend == 'webgpu') or net['errors'] or net['pending']
                or not net['loaded'] or (state['width'], state['height']) != (1920, 1080)):
            raise RuntimeError(state)
        path = folder / (name + '.jpg')
        page.screenshot(path=path, quality=95)
        with Image.open(path) as image:
            if image.size != (1920, 1080) or ImageStat.Stat(image.convert('L')).stddev[0] < 10:
                raise RuntimeError(path)
        if errors:
            raise RuntimeError(errors)
        path.with_suffix('.json').write_text(json.dumps(dict(
            riveraTrial=trial, frontage=frontage, camera=pose, hour=hour, weather=weather, state=state), indent=2))
        print(name, net, flush=True)
    page.close()


def compare(before, after, views, backend, trial=False, frontage=False):
    """Reject mismatched shots before using counters or publishing a pair."""
    for name in views:
        pose, hour, weather = VIEWS[name]
        pair = []
        for folder in (before, after):
            data = json.loads((folder / f'{name}.json').read_text())
            state = data['state']
            net = state['network']
            if (data['camera'] != list(pose) or data['hour'] != hour or data['weather'] != weather
                    or state['webgpu'] != (backend == 'webgpu') or state['clock'] != 0
                    or (state['width'], state['height']) != (1920, 1080)
                    or net['errors'] or net['pending'] or not net['loaded']):
                raise ValueError(f'{folder}/{name} does not match the target conditions')
            with Image.open(folder / f'{name}.jpg') as frame:
                if frame.size != (1920, 1080) or ImageStat.Stat(frame.convert('L')).stddev[0] < 10:
                    raise ValueError(f'{folder}/{name} has incorrect dimensions or insufficient contrast')
            if data.get('riveraTrial', False) != (trial and folder == after):
                raise ValueError(f'{folder}/{name} has incorrect trial metadata')
            if data.get('frontage', False) != (frontage and folder == after):
                raise ValueError(f'{folder}/{name} has incorrect frontage metadata')
            pair.append(state)
        a, b = pair
        keys = ('level', 'cars', 'people', 'parked', 'heroTriangles', 'facades', 'ssr', 'planar',
                'residentTiles', 'network')
        if frontage:
            # New material batches account for the tile delta. Reject an
            # ignored flag or extra scenery streaming into just one shot.
            if b['residentTriangles'] <= a['residentTriangles']:
                raise ValueError(f'{name} did not load the recessed bays')
            for key in ('residentTiles', 'uploadedTiles', 'activeTiles'):
                if b[key] - a[key] != b['tiles'] - a['tiles']:
                    raise ValueError(f'{name} has unmatched {key} outside the new batches')
            keys = tuple(key for key in keys if key != 'residentTiles')
        if trial:
            keys += ('activeTiles',)
        if trial or frontage:
            keys += ('player', 'near', 'far', 'visiblePeople', 'visibleParked')
        for key in keys:
            if trial and key == 'heroTriangles':
                if b[key] <= a[key]:
                    raise ValueError(f'{name} did not load the concept vehicle')
                continue
            if a[key] != b[key]:
                raise ValueError(f'{name} has mismatched {key}')
        print(name, {key: b[key] - a[key] for key in ('residentBytes', 'meshCount', 'textures', 'indices')})


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    parser.add_argument('--backend', choices=['webgpu', 'webgl'], default='webgpu')
    parser.add_argument('--view', action='append', choices=VIEWS, help='Repeat to select specific views')
    parser.add_argument('--compare', type=Path, metavar='BASELINE', help='Audit existing pairs without rendering')
    parser.add_argument('--frontage', action='store_true', help='Enable the recessed retail corner')
    parser.add_argument('--rivera-trial', action='store_true', help='Capture or audit the opt-in Rivera study')
    args = parser.parse_args()
    if args.compare:
        compare(args.compare, args.folder, args.view or VIEWS, args.backend, args.rivera_trial, args.frontage)
        raise SystemExit(0)
    with serve(WEB / 'public') as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=[
            '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--enable-features=Vulkan', '--use-vulkan=swiftshader'])
        review(browser, url, args.folder, args.backend, args.view or VIEWS, args.rivera_trial, args.frontage)
        browser.close()
