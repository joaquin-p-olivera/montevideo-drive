"""Capture matched, fixed-step driving and pedestrian views of the Solano return."""

import argparse
import json
import math
import os
import time
from pathlib import Path

from playwright.sync_api import sync_playwright
from migration import WEB, serve


def walk(t):
    # 5.4 m along the shopfront in three seconds, 3 m out on the sidewalk.
    along = 5.4 * (t - 0.5)
    tx = -74.878898 - 0.498497 * along
    ty = 191.038276 + 0.866891 * along
    return [tx - 3 * 0.866891, ty - 3 * 0.498497, tx, ty, 1.65 + 0.022 * math.sin(12 * math.pi * t)]


def threshold():
    # Inspect the contact line from 45 degrees, below the normal walking eye.
    x, y, *_ = walk(0.5 - 3 / 5.4)
    _, _, tx, ty, _ = walk(0.5)
    return [x, y, tx, ty, 1.20]


def capture(
    path, variant, mode, sequence=None, query="", weather="clear", *,
    play=False, fixed_exposure=True, defer_start=False, native=False,
):
    path.mkdir(parents=True, exist_ok=True)
    with serve(WEB / 'public') as root, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=[] if native else [
                '--enable-unsafe-webgpu',
                '--use-angle=swiftshader',
                '--enable-unsafe-swiftshader',
                '--enable-features=Vulkan',
                '--use-vulkan=swiftshader',
            ],
        )
        page = browser.new_page(viewport=dict(width=480, height=270))
        page.set_default_timeout(900000)
        errors = []

        def error(text):
            print(text[:500], flush=True)
            errors.append(text[:500])

        page.on('pageerror', lambda e: error(str(e)))
        page.on('response', lambda r: error(r.url) if r.status >= 400 else None)
        page.on(
            'console',
            lambda m: (
                error(m.text)
                if m.type == 'error'
                or any(
                    s in m.text
                    for s in [
                        'GPUValidationError',
                        'WebGPU startup failed',
                        'Invalid CommandBuffer',
                        'WebGPU uncaptured error',
                    ]
                )
                else None
            ),
        )
        if play:
            url = f'play.html?test=1&quality=ultra&hour=16&weather={weather}&fps=30&vehicle=gt'
            if fixed_exposure:
                url += '&exposure=fixed'
        else:
            url = (
                f'play.html?test=1&renderer=webgpu&quality=ultra&vehicle=gt&weather={weather}'
                '&hour=16&fps=30&rivera=showcase&temporal=1&exposure=fixed&storefront='
                + variant
            )
        page.goto(root + url + query, wait_until='commit')
        page.wait_for_function('window.ready || window.failed')
        if errors or page.evaluate('!!window.failed'):
            raise RuntimeError(errors)
        if not defer_start:
            page.locator('#start').click()
            page.add_style_tag(content='body>*:not(#world){display:none!important}')
        print('Ready', flush=True)

        def snap(name, tick, width, camera=None, hour=16, steps=2, weather="clear"):
            start = time.monotonic()
            if tick is None:
                state = page.evaluate('p=>study.view(p,0)', camera)
            else:
                state = page.evaluate("a=>study.passage(...a)", [tick, camera, steps])
            page.screenshot(path=path / (name + '.jpg'), quality=94)
            if (
                errors
                or not state['webgpu']
                or state['width'] != width
                or state['height'] != width * 9 // 16
                or state['network']['errors']
                or state['network']['pending']
                or (not play and not state['riveraModels'])
                or (play and state.get('showcase'))
            ):
                raise RuntimeError((errors, state))
            (path / (name + '.json')).write_text(
                json.dumps(dict(pose=camera, tick=tick, hour=hour, weather=weather, state=state))
            )
            print(
                name,
                tick,
                state['indices'],
                round(time.monotonic() - start, 2),
                state.get('storefront'),
                flush=True,
            )

        def set_hour(value):
            page.evaluate(
                """value => {
                const hour = document.getElementById('hour');
                hour.value = value * 60;
                hour.dispatchEvent(new Event('input'));
            }""",
                value,
            )

        def resize(width):
            page.set_viewport_size(dict(width=width, height=width * 9 // 16))
            page.evaluate("window.dispatchEvent(new Event('resize'))")

        if sequence:
            sequence(page, resize, snap, set_hour)
        if mode in ('all', 'motion', 'drive'):
            resize(1280)
            for i in range(60):
                snap(f'drive{i:03}', 104 + i * 2, 1280)
        if mode in ('all', 'motion', 'walk'):
            resize(1280)
            for i in range(90):
                snap(f'walk{i:03}', i * 2, 1280, walk(i / 89))
        if mode == 'sightlines':
            resize(1920)
            for tick in (34, 108, 170):
                snap(f'gt{tick}', tick, 1920)
        if mode in ('all', 'contact'):
            resize(1920)
            snap('threshold', 0, 1920, threshold())
        if mode in ('all', 'stills'):
            resize(1920)
            snap('corner', 0, 1920)
            snap('turn', 166, 1920)
            for name, t in [('approach', 0), ('front', 0.5), ('departure', 1)]:
                snap(name, 0, 1920, walk(t))
            set_hour(21.5)
            snap('night', 0, 1920, walk(0.5), 21.5)
        browser.close()
        if errors:
            raise RuntimeError(errors[:3])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('path', type=Path)
    parser.add_argument('variant', choices=['off', 'coffee', 'books'])
    parser.add_argument(
        '--mode',
        choices=['all', 'motion', 'drive', 'walk', 'stills', 'sightlines', 'contact'],
        default='all',
    )
    args = parser.parse_args()
    capture(args.path, args.variant, args.mode)
