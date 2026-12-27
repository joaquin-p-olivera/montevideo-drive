#!/usr/bin/env python3
"""Verify the Rivera temporal pipeline in a built game. SwiftShader is not a timing test."""

import argparse
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

from migration import WEB, serve


def cable_gaps(path):
    """Count low-contrast rows on the diagonal wire at tick 112, 640x360."""
    from PIL import Image

    with Image.open(path) as frame:
        if frame.size != (640, 360):
            raise RuntimeError('The cable probe requires 640x360')
        grey = frame.convert('L')
    gaps = 0
    for y in range(24, 55):
        x = round(414 - (y - 18) * 0.54)
        background = (grey.getpixel((x - 4, y)) + grey.getpixel((x + 4, y))) / 2
        darkest = min(grey.getpixel((x + dx, y)) for dx in range(-2, 3))
        if background - darkest < 12:
            gaps += 1
    return gaps


def capture(output, variant, sequence=False):
    output.mkdir(parents=True, exist_ok=True)
    errors = []

    def console(message):
        if message.type == 'error' or any(
            s in message.text
            for s in ('GPUValidationError', 'Invalid CommandBuffer', 'WebGPU uncaptured error')
        ):
            errors.append(message.text[:500])

    suffix = '' if variant == 'base' else '&realism=1'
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
        frames = []
        ticks = range(100, 148, 2) if sequence else (108, 110, 112)
        for tick in ticks:
            state = page.evaluate(f'study.passage({tick})')
            page.screenshot(path=output / f'{variant}-{tick}.png')
            quality = state['riveraQuality']
            if sequence and tick == 112:
                quality['cableGaps'] = cable_gaps(output / f'{variant}-{tick}.png')
            print(variant, tick, quality, flush=True)
            if errors or not state['webgpu'] or not quality['temporal']:
                raise RuntimeError(('Invalid WebGPU frame', errors[:3]))
            if quality['reproject'] != (variant == 'real') or not quality['softSun']:
                raise RuntimeError(quality)
            frames.append(dict(tick=tick, quality=quality, player=state['player'], maps=state['sunMaps']))
        (output / f'{variant}.json').write_text(json.dumps(frames, indent=2))
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    parser.add_argument('--variant', choices=['base', 'real'])
    parser.add_argument('--sequence', action='store_true', help='Capture 24 frames and probe the wire (Pillow)')
    args = parser.parse_args()
    for variant in ([args.variant] if args.variant else ['base', 'real']):
        capture(args.output, variant, args.sequence)
