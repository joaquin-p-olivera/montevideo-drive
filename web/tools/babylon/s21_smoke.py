#!/usr/bin/env python3
"""Verify the optional Rivera models in a built game. SwiftShader is not a timing test."""

import argparse
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from migration import WEB, serve


def capture(output, models):
    output.mkdir(parents=True, exist_ok=True)
    vehicle = 'taxi' if models in ('taxi', 'all') else 'sedan'
    people = models in ('people', 'all')
    expected = dict(requested=models, vehicle=vehicle, people=2 if people else 0, ready=True)
    assets = set()
    if people:
        page = json.loads((WEB / 'public/babylon/diversity/cast.json').read_text())[2]
        pair = page['actors'][4:6]
        expected.update(pair=10, actors=[a['key'] for a in pair])
        assets.update('/babylon/diversity/2/' + f for f in page['images'] + [a['file'] for a in pair])
    if models == 'base':
        expected = {}
    if vehicle == 'taxi':
        assets.add('/models/elysee-taxi.glb')
    errors = []
    loaded = set()

    def response(r):
        path = urlsplit(r.url).path
        if r.status >= 400:
            errors.append(f'{r.status} {path}')
        elif path.startswith('/models/s21/'):
            errors.append('Legacy S21 download ' + path)
        elif path == '/models/elysee-taxi.glb' or (
            path.startswith('/babylon/diversity/') and path.endswith(('.gz', '.webp'))
        ):
            loaded.add(path)

    def console(message):
        if message.type == 'error' or any(
            s in message.text
            for s in ('GPUValidationError', 'Invalid CommandBuffer', 'WebGPU uncaptured error')
        ):
            errors.append(message.text[:500])

    suffix = '' if models == 'base' else '&models=' + models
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
        page = browser.new_page(viewport=dict(width=640, height=360))
        page.set_default_timeout(900000)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.on('response', response)
        page.on('requestfailed', lambda req: errors.append(f'{req.url} {req.failure}'))
        page.on('console', console)
        page.goto(
            root + 'play.html?test=1&renderer=webgpu&quality=ultra&vehicle=sedan'
            '&weather=clear&hour=16&fps=30&rivera=showcase&temporal=1' + suffix,
            wait_until='commit',
        )
        page.wait_for_function('window.ready || window.failed')
        if page.evaluate('!!window.failed || !window.ready') or errors:
            raise RuntimeError(('Startup failed', errors))
        page.locator('#start').click()
        page.add_style_tag(content='body>*:not(#world){display:none!important}')
        print('Ready', flush=True)
        state = page.evaluate('study.frame(-1,108/60,2)')
        page.screenshot(path=output / f'{models}.png')
        (output / f'{models}.json').write_text(
            json.dumps(dict(tick=108, state=state, assets=sorted(loaded), errors=errors), indent=2)
        )
        poses = page.evaluate('study.portraits()')
        if len(poses) != 2:
            raise RuntimeError(('Missing portrait anchors', poses))
        for actor in poses:
            # Settle temporal history after a portrait camera cut.
            for _ in range(3):
                page.evaluate('p => study.view(p)', actor['pose'])
            page.screenshot(path=output / f"{models}-{actor['name']}.png")
        browser.close()

    actual = state.get('models21') or {}
    if (
        errors
        or loaded != assets
        or (models == 'base' and 'models21' in state)
        or any(actual.get(key) != value for key, value in expected.items())
        or not state['webgpu']
        or not state['riveraModels']
        or state['network']['errors']
        or state['network']['pending']
        or (state['cars'], state['people']) != (100, 200)
    ):
        raise RuntimeError((errors, loaded, actual, state['network'], state['cars'], state['people']))
    print(actual, sorted(loaded), output, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', nargs='?', type=Path, default=Path('/tmp/s21-smoke'))
    parser.add_argument('--models', choices=['all', 'people', 'base', 'civil', 'taxi'], default='all')
    args = parser.parse_args()
    capture(args.output, args.models)
