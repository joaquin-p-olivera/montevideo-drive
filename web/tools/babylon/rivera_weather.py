"""Capture the lobby, Donizetti paving, coastal bend and matched input in regular Play."""

import argparse
import json
import math
import shutil
from pathlib import Path

from PIL import Image

from compare_lighting import film, preview
from solano_capture import capture

LOBBY = [-81.56, 214.84, 16.52, -88.75, 228, 17.05]
TOWER = [-99, 190, 17.8, -100, 229, 30]
DON = [-188.87618, 89.91497, 23.02, -191.4325, 88.34487, 21.65]
SHOTS = {'entry': LOBBY, 'approach': [-98.1, 207, 17.15, -88.75, 228, 17.2], 'tower': TOWER}
COAST = {'x': 130, 'y': -25.5, 'heading': 0.547}
N = 14
HOLD = 6


def run(folder, mode):
    def scene(page, resize, snap, set_hour):
        def step(n):
            page.evaluate('n => { for (let i = 0; i < n; i++) study.tick(1 / 30); }', n)

        def shot(name, pose=None, width=1920):
            state = page.evaluate('p => p ? study.view(p) : study.settle()', pose)
            net = state['network']
            if net['errors'] or net['pending'] or state.get('showcase') or not all(
                state[k] for k in ('webgpu', 'playDetails', 'districtReady', 'motionAA')
            ) or (state['width'], state['height']) != (width, width * 9 // 16):
                raise ValueError((name, net, state['width'], state['height']))
            obs = page.evaluate('study.observer()')
            page.screenshot(path=folder / (name + '.jpg'), quality=94)
            data = dict(camera=pose or [obs[k] for k in ('mode', 'x', 'y', 'z', 'heading', 'speed')],
                        seconds=state['clock'], hour=page.locator('#hour').input_value(),
                        weather=page.locator('#weather').input_value(), width=width)
            (folder / (name + '.json')).write_text(json.dumps(data))
            print(name, data['camera'][:3], flush=True)

        def coast():
            page.evaluate('start => study.frame(-1, 0, 2, start)', COAST)
            page.evaluate('study.keyframe(0)')

        if mode in ('all', 'stills'):
            resize(1920)
            for key, pose in SHOTS.items():
                shot(key, pose)
        if mode in ('all', 'stills', 'shoreline'):
            resize(480)
            coast()
            resize(1920)
            shot('coast')

        for route in ('walk', 'drive'):
            if mode not in ('all', route) and not (mode == 'shoreline' and route == 'drive'):
                continue
            resize(480)
            page.keyboard.press('r')
            if route == 'walk':
                page.evaluate('study.settle()')
                page.keyboard.press('f')
                step(90)
            else:
                coast()
            resize(1280)
            page.keyboard.down('w')
            for i in range(N):
                step(29 if i == 0 and route == 'drive' else HOLD)
                shot(f'{route}{i:03}', width=1280)
            page.keyboard.up('w')

        if mode in ('all', 'rain'):
            resize(480)
            page.keyboard.press('r')
            page.evaluate("""() => {
                const control = document.getElementById('weather');
                control.value = 'rain';
                control.dispatchEvent(new Event('change'));
            }""")
            resize(1920)
            step(24)
            shot('half', TOWER)
            step(24)
            shot('wet', TOWER)
            shot('don', DON)

    capture(folder, None, 'play', scene, play=True, fixed_exposure=False)


def pavement(image):
    # Exact half-open 1080p box requested in the art review of #563.
    hist = image.crop((1428, 975, 1495, 1002)).convert('L').histogram()

    def percentile(f):
        count = 0
        for value, pixels in enumerate(hist):
            count += pixels
            if count >= sum(hist) * f:
                return value

    return dict(median=percentile(.5), spread=percentile(.9) - percentile(.1))


def compare(before, after, target):
    shots = [*SHOTS, 'coast', 'half', 'wet', 'don']
    routes = ['walk', 'drive']
    rows = {}
    for key, folder in [('before', before), ('after', after)]:
        (target / key).mkdir(parents=True, exist_ok=True)
        for name in shots + [f'{route}{i:03}' for route in routes for i in range(N)]:
            row = rows.setdefault(name, {})
            data = json.loads((folder / (name + '.json')).read_text())
            weather = 'rain' if name in ('half', 'wet', 'don') else 'clear'
            width = 1920 if name in shots else 1280
            if (data['hour'], data['weather'], data['width']) != ('960', weather, width):
                raise ValueError((name, data))
            if name not in shots and data['camera'][0] != name[:-3]:
                raise ValueError((name, data['camera']))
            if key == 'before':
                row.update(data)
            elif any(row[k] != data[k] for k in data):
                raise ValueError(f'Unmatched state for {name}: {row} vs {data}')
            source = folder / (name + '.jpg')
            with Image.open(source) as image:
                if image.size != (width, width * 9 // 16):
                    raise ValueError((name, image.size))
                if name in ('tower', 'half', 'wet'):
                    row[key] = pavement(image)
            if name in shots:
                shutil.copyfile(source, target / key / source.name)

    for name, seconds in [('half', .8), ('wet', 1.6)]:
        if not math.isclose(rows[name]['seconds'], seconds) or rows[name]['camera'] != rows['tower']['camera']:
            raise ValueError(f'Wrong transition time or camera at {name}')
    for route in routes:
        distance = math.dist(rows[route + '000']['camera'][1:3], rows[f'{route}{N - 1:03}']['camera'][1:3])
        if distance < (3 if route == 'walk' else 8):
            raise ValueError(f'{route} only travelled {distance} m')
        video = target / (route + '.mp4')
        film(before, after, route, video, samples=N, hold=HOLD, crf=23)
        preview(video, samples=N, hold=HOLD)
    (target / 'review.json').write_text(json.dumps(rows, indent=2) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--mode', default='all', choices=['all', 'stills', 'walk', 'drive', 'rain', 'shoreline'])
    parser.add_argument('--compare', nargs=2, type=Path, metavar=('BEFORE', 'AFTER'))
    args = parser.parse_args()
    if args.compare:
        compare(*args.compare, args.folder)
    else:
        run(args.folder, args.mode)
