#!/usr/bin/env python3
"""Capture paired Play frames. Use pair=solano in a real browser for FPS."""

import argparse
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

from migration import WEB, serve


def drive(root, target, experiment, width, step, ticks):
    frames = []
    errors = []
    target.mkdir(parents=True, exist_ok=True)

    def console(message):
        if message.type == 'error' or any(key in message.text for key in (
            'GPUValidationError', 'Invalid CommandBuffer', 'WebGPU uncaptured error'
        )):
            errors.append(message.text[:500])

    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-webgpu', '--use-angle=swiftshader',
                  '--enable-unsafe-swiftshader', '--enable-features=Vulkan',
                  '--use-vulkan=swiftshader'],
        )
        page = browser.new_page(viewport={'width': 960, 'height': 540})
        page.set_default_timeout(420000)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.on('console', console)
        query = '?test=1&quality=ultra&fps=30&hour=12&weather=clear'
        page.goto(root + 'play.html' + query + ('&solano=1' if experiment else ''), wait_until='commit')
        page.wait_for_function('window.ready || window.failed')
        if errors or page.evaluate('!!window.failed'):
            raise RuntimeError(errors)
        page.locator('#start').click()
        page.add_style_tag(content='body>*:not(#world){display:none!important}')
        page.set_viewport_size(dict(width=width, height=width*9//16))
        page.locator('#resolution').evaluate("el => {el.value='0';el.dispatchEvent(new Event('change'))}")
        for tick in range(0, ticks + 1, step):
            state = page.evaluate('tick => study.passage(tick)', tick)
            page.screenshot(path=target / f'run{tick:03}.png')
            if errors or not state['webgpu'] or state['network']['errors']:
                raise RuntimeError((tick, errors, state['network']))
            if (state['width'], state['height'], state['cars'], state['people'],
                    state['motionAA']) != (width, width*9//16, 100, 200, not experiment):
                raise RuntimeError(f'Unexpected profile at {tick}')
            if experiment and (state['mainSamples'] != 4 or state['postPasses']):
                raise RuntimeError(f'Unexpected render pipeline at {tick}')
            frames.append((state['chase'], state['player'], state['heroTriangles']))
            (target / f'run{tick:03}.json').write_text(json.dumps(state))
        browser.close()
    return frames


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--width', type=int, choices=(1280, 1920), default=1280)
    parser.add_argument('--step', type=int, choices=(2, 4), default=4)
    parser.add_argument('--ticks', type=int, default=248)
    options = parser.parse_args()
    if not 0 < options.ticks <= 520 or options.ticks % options.step:
        parser.error('ticks must be a multiple of step, between step and 520')
    with serve(WEB / 'public') as root:
        a, b = (drive(root, options.output / label, variant, options.width,
                      options.step, options.ticks)
                for label, variant in [('play', False), ('solano', True)])
    if a != b:
        raise RuntimeError('Vehicle, camera or body geometry differ')
    print(len(a), 'matched frames at', 60 // options.step, 'samples per simulated second')
