"""Capture identical driving inputs and sky states on two Showcase revisions."""

import argparse
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright
from migration import WEB, serve

VIEWS = [
    ('drive', None, 16, 'clear'),
    ('tower', [-87, 202, 17.4, -93, 232, 33], 16, 'clear'),
    ('terraces', [-94, 211, 28, -91, 231, 32], 16, 'clear'),
    ('mural', [-123.4, 178, 17.2, -118.8, 170.2, 19.3], 16, 'clear'),
    ('shops', [-116.2, 186.75, 16.8, -106.5, 179.7, 17.32], 16, 'clear'),
    ('grido', [-114, 179.8, 16.89, -111.41, 175.81, 16.55], 16, 'clear'),
    ('night', [-116.2, 186.75, 16.8, -106.5, 179.7, 17.32], 21.5, 'clear'),
    ('rain', [-123.4, 178, 17.2, -118.8, 170.2, 19.3], 16, 'rain'),
]
TICKS = list(range(34, 178, 8))


def capture(path, mode):
    path.mkdir(parents=True, exist_ok=True)
    with serve(WEB / 'public') as root, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=[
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
                        'Invalid CommandBuffer',
                        'WebGPU uncaptured error',
                    ]
                )
                else None
            ),
        )
        page.goto(
            root
            + 'play.html?test=1&renderer=webgpu&quality=ultra&vehicle=gt&weather=clear&hour=16&fps=30&rivera=showcase&temporal=1',
            wait_until='commit',
        )
        page.wait_for_function('window.ready || window.failed')
        if errors or page.evaluate('!!window.failed'):
            raise RuntimeError(errors)
        page.locator('#start').click()
        page.add_style_tag(content='body>*:not(#world){display:none!important}')
        print('Ready', flush=True)

        def snap(name, tick, hour, weather, width, pose=None):
            state = (
                page.evaluate('p=>study.view(p)', pose)
                if pose
                else page.evaluate('tick=>study.frame(-1,tick/60,2)', tick)
            )
            page.screenshot(path=path / (name + '.jpg'), quality=94)
            if (
                errors
                or not state['webgpu']
                or state['width'] != width
                or state['height'] != width * 9 // 16
                or state['network']['errors']
                or state['network']['pending']
                or not state['riveraModels']
            ):
                raise RuntimeError((errors, state))
            (path / (name + '.json')).write_text(
                json.dumps(dict(pose=pose, tick=tick, hour=hour, weather=weather, state=state))
            )
            print(name, tick, state['indices'], flush=True)

        def resize(width):
            page.set_viewport_size(dict(width=width, height=width * 9 // 16))
            page.evaluate("window.dispatchEvent(new Event('resize'))")

        if mode != 'stills':
            resize(1280)
            for i, tick in enumerate(TICKS):
                snap(f'f{i:03}', tick, 16, 'clear', 1280)
        if mode != 'motion':
            resize(1920)
            for name, pose, hour, weather in VIEWS:
                page.evaluate(
                    """([hour, weather]) => {
                    for (const [id, value, evt] of [['weather', weather, 'change'], ['hour', hour*60, 'input']]) {
                        const control = document.getElementById(id);
                        if (control.value !== String(value)) {
                            control.value = value;
                            control.dispatchEvent(new Event(evt));
                        }
                    }
                }""",
                    [hour, weather],
                )
                snap(name, 108, hour, weather, 1920, pose)
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('path', type=Path)
    parser.add_argument('--mode', choices=['all', 'motion', 'stills'], default='all')
    args = parser.parse_args()
    capture(args.path, args.mode)
