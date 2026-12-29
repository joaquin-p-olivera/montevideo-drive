"""Sample the normal Play cameras with matching input on two builds."""

import argparse
import json
import time
from pathlib import Path

from solano_capture import capture


def review(page, resize, snap, set_hour):
    def weather(name):
        page.evaluate("""value => {
            const menu = document.getElementById('weather');
            menu.value = value;
            menu.dispatchEvent(new Event('change'));
        }""", name)

    def record(name, width):
        start = time.monotonic()
        state = page.evaluate('study.settle()')
        observer = page.evaluate('study.observer()')
        if not state['webgpu'] or not state['motionAA'] or state['network']['errors'] or state['network']['pending']:
            raise RuntimeError(state)
        if (state['width'], state['height']) != (width, width * 9 // 16):
            raise RuntimeError('Incorrect internal size')
        hour, sky = page.evaluate("""() => [
            Number(document.getElementById('hour').value) / 60, document.getElementById('weather').value
        ]""")
        page.screenshot(path=args.output / (name + '.jpg'), quality=94)
        data = dict(observer=observer, hour=hour, weather=sky, state=state)
        (args.output / (name + '.json')).write_text(json.dumps(data))
        print(name, hour, sky, observer['mode'], round(observer['x'], 2), round(observer['y'], 2),
              round(time.monotonic() - start, 1))

    if args.mode in ('all', 'stills'):
        for name, hour, sky in [('noon', 12, 'clear'), ('sunset', 18.5, 'clear'), ('night', 22, 'clear'),
                                ('cloudy', 16, 'cloudy'), ('wet', 16, 'wet')]:
            resize(480)
            set_hour(hour)
            weather(sky)
            resize(1920)
            record(name, 1920)
    if args.mode == 'stills':
        return
    for action, hour in [('walk', 12), ('drive', 18.5)]:
        if args.mode not in ('all', 'motion', action):
            continue
        resize(480)
        weather('clear')
        set_hour(hour)
        page.keyboard.press('r')
        page.evaluate('study.settle()')
        if action == 'walk':
            page.keyboard.press('f')
            page.evaluate('() => { for (let i = 0; i < 90; i++) study.tick(1/30) }')
        resize(1280)
        page.keyboard.down('w')
        for i in range(20):
            steps = 20 if i == 0 and action == 'drive' else 4
            page.evaluate('n => { for (let i = 0; i < n; i++) study.tick(1/30) }', steps)
            record(f'{action}{i:03}', 1280)
        page.keyboard.up('w')
        resize(1920)
        record(action, 1920)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--mode', default='all', choices=['all', 'stills', 'motion', 'walk', 'drive'])
    args = parser.parse_args()
    capture(args.output, None, 'play', review, play=True, fixed_exposure=False)
