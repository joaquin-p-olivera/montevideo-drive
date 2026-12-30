"""Capture regular WebGPU Play with production exposure and matching input."""

import argparse
import json
import math
import shutil
from pathlib import Path

from PIL import Image

from compare_lighting import film, preview

from solano_capture import capture

VIEWS = {
    'tower': [-99, 190, 17.8, -100, 229, 30],
    'terraces': [-94, 211, 28, -91, 231, 32],
}
N = 16
HOLD = 6
ROUTES = {'walk': 12, 'drive': 18.5}
STILLS = {**dict.fromkeys(VIEWS, 16), 'night': 22, 'coast': 16, **ROUTES}


def run(folder, mode, weather_check=False):
    def scene(page, resize, snap, set_hour):
        def shot(name, width, pose=None):
            if pose:
                state = page.evaluate('pose => study.view(pose)', pose)
            else:
                state = page.evaluate('study.settle()')
            net = state['network']
            if net['errors'] or net['pending'] or state.get('showcase') or not all(
                state[k] for k in ('webgpu', 'playDetails', 'districtReady', 'motionAA')
            ) or (state['width'], state['height']) != (width, width * 9 // 16):
                raise ValueError((name, state))
            if name in VIEWS:
                architecture = state.get('architecture') or {}
                if len(architecture.get('towers', [])) != 3 or not architecture.get('triangles'):
                    raise ValueError(f'Missing Diamantis elevations in {name}')
            obs = page.evaluate('study.observer()')
            page.screenshot(path=folder / (name + '.jpg'), quality=94)
            data = dict(camera=pose or [obs[k] for k in ('mode', 'x', 'y', 'z', 'heading', 'speed')],
                        seconds=state['clock'], hour=page.locator('#hour').input_value(),
                        weather=page.locator('#weather').input_value(), width=width)
            (folder / (name + '.json')).write_text(json.dumps(data))
            print(name, data['camera'][:3], flush=True)

        if mode in ('all', 'stills'):
            resize(1920)
            for key, pose in VIEWS.items():
                shot(key, 1920, pose)
            for name, hour in [('night', 22), ('coast', 16)]:
                resize(480)
                set_hour(hour)
                if name == 'coast':
                    page.evaluate('study.frame(-1, 0, 2, {x:130, y:-25.5, heading:0.547})')
                    page.evaluate('study.keyframe(0)')
                resize(1920)
                shot(name, 1920)

        for route, hour in ROUTES.items():
            if mode not in ('all', 'motion', route):
                continue
            resize(480)
            set_hour(hour)
            page.keyboard.press('r')
            page.evaluate('study.settle()')
            if route == 'walk':
                page.keyboard.press('f')
                page.evaluate('() => { for (let i = 0; i < 90; i++) study.tick(1/30); }')
            resize(1280)
            page.keyboard.down('w')
            for i in range(N):
                page.evaluate('n => { for (let i = 0; i < n; i++) study.tick(1/30); }',
                              20 if i == 0 and route == 'drive' else HOLD)
                shot(f'{route}{i:03}', 1280)
            page.keyboard.up('w')
            resize(1920)
            shot(route, 1920)

        if weather_check:
            resize(480)
            page.keyboard.press('r')
            set_hour(16)
            page.evaluate("""() => {
                const control = document.getElementById('weather');
                control.value = 'rain';
                control.dispatchEvent(new Event('change'));
            }""")
            resize(1920)
            for name, seconds in [('cloudburst', .8), ('rain', 1.6)]:
                page.evaluate('() => { for (let i = 0; i < 24; i++) study.tick(1/30); }')
                shot(name, 1920, VIEWS['tower'])
                state = json.loads((folder / (name + '.json')).read_text())
                if state['weather'] != 'rain' or not math.isclose(state['seconds'], seconds):
                    raise ValueError(f'Unexpected weather input at {name}')

    capture(folder, None, 'play', scene, play=True, fixed_exposure=False)


def read_sample(folder, name, key):
    data = json.loads((folder / (name + '.json')).read_text())
    width = 1920 if name == key else 1280
    mode = 'walk' if key == 'walk' else 'drive'
    if int(data['hour']) != STILLS[key] * 60 or data['weather'] != 'clear' or data['width'] != width:
        raise ValueError(f'Unexpected preset at {folder}/{name}')
    if key in VIEWS:
        if data['camera'] != VIEWS[key]:
            raise ValueError(f'Unexpected camera at {folder}/{name}')
    elif data['camera'][0] != mode:
        raise ValueError(f'Unexpected observer at {folder}/{name}')
    with Image.open(folder / (name + '.jpg')) as image:
        if image.size != (width, width * 9 // 16):
            raise ValueError(f'Invalid image dimensions at {folder}/{name}')
        image.verify()
    return data


def compare(before, after, target):
    report = {}
    names = [(key, key) for key in STILLS]
    names.extend((f'{route}{i:03}', route) for route in ROUTES for i in range(N))
    for name, key in names:
        a, b = (read_sample(folder, name, key) for folder in (before, after))
        if not math.isclose(a['seconds'], b['seconds'], abs_tol=1e-6) or any(
            x != y and not math.isclose(x, y, abs_tol=1e-4)
            for x, y in zip(a['camera'], b['camera'], strict=True)
        ):
            raise ValueError(f'Unmatched samples at {name}')
        report[name] = a
    for route in ROUTES:
        track = [report[f'{route}{i:03}'] for i in range(N)]
        if any(not math.isclose(b['seconds'] - a['seconds'], HOLD / 30) for a, b in zip(track, track[1:])):
            raise ValueError(f'Irregular step in {route}')
        travel = math.dist(track[0]['camera'][1:3], track[-1]['camera'][1:3])
        if travel < (2 if route == 'walk' else 10):
            raise ValueError(f'Insufficient travel in {route}')
    for source, label in [(before, 'before'), (after, 'after')]:
        destination = target / label
        destination.mkdir(parents=True, exist_ok=True)
        for key in STILLS:
            shutil.copyfile(source / (key + '.jpg'), destination / (key + '.jpg'))
    for key in ('cloudburst', 'rain'):
        if (after / (key + '.jpg')).exists():
            with Image.open(after / (key + '.jpg')) as image:
                if image.size != (1920, 1080):
                    raise ValueError(f'Unexpected dimensions at {key}')
            report[key] = json.loads((after / (key + '.json')).read_text())
            shutil.copyfile(after / (key + '.jpg'), target / 'after' / (key + '.jpg'))
    for route in ROUTES:
        video = target / (route + '.mp4')
        film(before, after, route, video, samples=N, hold=HOLD)
        preview(video, samples=N, hold=HOLD)
    (target / 'capture.json').write_text(json.dumps(report, indent=2) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--mode', default='all', choices=['all', 'motion', 'stills', *ROUTES])
    parser.add_argument('--weather-check', action='store_true', help='Sample the rain transition at the tower')
    parser.add_argument('--compare', nargs=2, type=Path, metavar=('BEFORE', 'AFTER'))
    args = parser.parse_args()
    if args.compare:
        compare(*args.compare, args.folder)
    else:
        run(args.folder, args.mode, args.weather_check)
