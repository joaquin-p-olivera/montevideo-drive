#!/usr/bin/env python3
"""Compare normal Play at fixed simulation ticks. SwiftShader is not a timing test."""

import argparse
import json
import math
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

from migration import WEB, serve


def rail_motion(paths):
    """Fixed section between posts. Includes real camera motion, compare identical sweeps only."""
    from PIL import Image, ImageChops, ImageStat

    previous = None
    changes = []
    for path in paths:
        with Image.open(path) as frame:
            if frame.size != (640, 360):
                raise ValueError('The rail region requires 640x360 captures')
            patch = frame.crop((70, 179, 110, 185)).convert('L')
        if previous is not None:
            changes.append(ImageStat.Stat(ImageChops.difference(previous, patch)).mean[0])
        previous = patch
    return sum(changes) / len(changes)


def stroke_gaps(path):
    """Count columns without a bright stroke at the first 720p pose only."""
    from PIL import Image

    with Image.open(path) as frame:
        gray = frame.convert('L')
        if gray.size != (1280, 720):
            raise ValueError('Stroke positions require a 1280x720 capture')
        for label, x, y, width, height in [('sign', 337, 227, 52, 11), ('roof', 567, 230, 113, 15)]:
            gaps = sum(max(gray.getpixel((i, j)) for j in range(y, y + height)) < 90
                       for i in range(x, x + width))
            print(label, 'columns below 90/255', gaps, '/', width)


def review_motion(output):
    """Check the fixed 960x540 sequence, without interpreting capture speed as FPS."""
    from PIL import Image

    # Follow the projected horizontal strokes, not the same screen pixels.
    # Count weak columns separately from the motion of the grille texture.
    regions = [('sign', 378, 179, 30, 8, 2.2), ('roof', 540, 175, 100, 5, 1.8)]
    gaps = {name: [] for name, *_ in regions}
    previous = None
    variation = []
    blade_contrast = []
    for i in range(15):
        with Image.open(output / f'bus{i}.png') as frame:
            if frame.size != (960, 540):
                raise ValueError('Expected the 960x540 bus sweep')
            gray = frame.convert('L')
        for name, x, y, w, h, speed in regions:
            left = x - round(i * speed)
            gaps[name].append(sum(max(gray.getpixel((u, v)) for v in range(y, y+h)) < 90
                                  for u in range(left, left+w)))
        # Sample between the corner lights. Linear interpolation compensates
        # for the approximate 1.8 px per step camera shift at the front bumper.
        x = 547 - (i - 8) * 1.8
        left = math.floor(x)
        t = x - left
        patch = [(1-t)*gray.getpixel((u, v)) + t*gray.getpixel((u+1, v))
                 for v in range(338, 353) for u in range(left, left+74)]
        if i >= 5:
            # A dark, featureless intake scores well on frame variation.
            # Measure the horizontal blades independently by averaging
            # across the grille, then comparing adjacent interior rows.
            rows = [sum(patch[j:j+74])/74 for j in range(4*74, 15*74, 74)]
            blade_contrast.append(sum(abs(a-b) for a, b in zip(rows, rows[1:])) / (len(rows)-1))
            variation.append(sum(abs(a-b) for a, b in zip(patch, previous)) / len(patch))
        previous = patch
    print('Columns below 90/255 per position', gaps)
    print('Grille mean absolute change after warmup', sum(variation)/len(variation))
    print('Grille vertical contrast after warmup', sum(blade_contrast)/len(blade_contrast))
    previous = None
    for i in range(105):
        state = json.loads((output / f'drive{i}.json').read_text())
        if state['network']['errors'] or not state['motionAA']:
            raise RuntimeError(('Incomplete WebGPU drive', i))
        with Image.open(output / f'drive{i}.png') as frame:
            current = frame.convert('RGB').tobytes()
            if frame.size != (960, 540) or current == previous:
                raise RuntimeError(('Unexpected resolution or repeated frame', i))
            previous = current


def review_parapet(page, output, errors):
    """Follow the taxi approach on Rivera, then check the ribs at six metres."""
    from PIL import Image, ImageStat

    def point(u, v, h):
        return [-112.795 + .80541*u + .59272*v, 174.65 + .59272*u - .80541*v, h]

    for i, x in enumerate([-15, -9, -20, -4, 2, 6, 10]):
        cam = point(x, -11, 18.4) + point(x+20, -10, 16.6)
        if i == 6:
            cam = point(10, -6, 18.1) + point(10, 0, 19)
        state = page.evaluate('cam => study.view(cam)', cam)
        page.screenshot(path=output / f'{i:02}.png')
        if errors or not state['webgpu'] or (state['width'], state['height']) != (960, 540):
            raise RuntimeError((i, errors[:2]))

    # Across a single vertical rib the light should vary little with height.
    # Check lateral contrast separately to reject a plain, featureless sheet.
    with Image.open(output / '01.png') as frame:
        patch = frame.convert('L').crop((642, 193, 731, 219))
        vertical = sum(ImageStat.Stat(patch.crop((x, 0, x+1, patch.height))).stddev[0]
                       for x in range(patch.width)) / patch.width
    with Image.open(output / '06.png') as frame:
        patch = frame.convert('L').crop((130, 171, 830, 261))
        horizontal = sum(ImageStat.Stat(patch.crop((0, y, patch.width, y+1))).stddev[0]
                         for y in range(patch.height)) / patch.height
    print('Ta-Ta · mean vertical / horizontal luma deviation', round(vertical, 2), round(horizontal, 2))


def capture(output, variant, bus=False, hd=False, drive=False, motion=False, parapet=False):
    output.mkdir(parents=True, exist_ok=True)
    errors = []

    def console(message):
        if message.type == 'error' or any(
            s in message.text
            for s in ('GPUValidationError', 'Invalid CommandBuffer', 'WebGPU uncaptured error')
        ):
            errors.append(message.text[:500])

    suffix = '&stability=0' if variant == 'base' else ''
    if bus or drive:
        suffix = '&quality=ultra&temporal=' + ('1' if variant == 'play' else '0')
    if motion:
        suffix = '&quality=ultra'
    if parapet:
        suffix = '&quality=ultra&fps=30&hour=12&weather=clear'
        if variant == 'base':
            suffix += '&spatial=0&stability=0&temporal=0'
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
        width, height = (1280, 720) if hd else (640, 360)
        if drive or motion or parapet:
            width, height = 960, 540
        page = browser.new_page(viewport=dict(width=width, height=height))
        page.set_default_timeout(900000)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.on('requestfailed', lambda req: errors.append(f'{req.url} {req.failure}'))
        page.on('console', console)
        page.goto(root + 'play.html?test=1' + suffix, wait_until='commit')
        page.wait_for_function('window.ready || window.failed')
        if errors or page.evaluate('!!window.failed'):
            raise RuntimeError(errors[:2])
        page.locator('#start').click()
        page.add_style_tag(content='body>*:not(#world){display:none!important}')
        if parapet:
            review_parapet(page, output, errors)
            browser.close()
            return
        if motion:
            def check(state):
                if errors or not state['webgpu'] or not state['motionAA']:
                    raise RuntimeError(('Default WebGPU Play failed', errors[:2]))
                if (state['width'], state['height']) != (width, height):
                    raise RuntimeError('Unexpected internal resolution')

            x, y, z, angle = page.evaluate('study.busPose()')
            c, s = math.cos(angle), math.sin(angle)
            for i in range(15):
                # Translate camera and target together, without orbiting the bus.
                offset = 1.55 - .021*i
                cam = [x+11.4*c+offset*s, y+11.4*s-offset*c, z+1.6,
                       x+5*c+offset*s, y+5*s-offset*c, z+1.72]
                check(page.evaluate('c => study.view(c)', cam))
                page.screenshot(path=output / f'bus{i}.png')
            # Use actual key events. After reset, present at 30 Hz simulation
            # time without waiting for remote sectors between frames.
            check(page.evaluate('study.passage(0)'))
            page.keyboard.down('w')
            for i in range(1, 126):
                if i in (53, 95):
                    page.keyboard.up('w' if i == 53 else 'd')
                    page.keyboard.down('d' if i == 53 else 'w')
                if i < 21:
                    page.evaluate('study.tick(1/30)')
                    continue
                state = page.evaluate('study.keyframe(1/30)')
                check(state)
                page.screenshot(path=output / f'drive{i-21}.png')
                (output / f'drive{i-21}.json').write_text(json.dumps(state))
            if errors or state['player']['distance'] < 20:
                raise RuntimeError(('Incomplete drive', errors[:2]))
            browser.close()
            return
        if drive:
            frames = []
            for tick in [0, 34, 54, *range(60, 302, 2)]:
                state = page.evaluate('t => study.passage(t)', tick)
                if errors or not state['webgpu'] or state['motionAA'] != (variant == 'play'):
                    raise RuntimeError((tick, errors[:2]))
                if (state['width'], state['height']) != (width, height):
                    raise RuntimeError('Unexpected internal resolution')
                if tick >= 60:
                    page.screenshot(path=output / f'{variant}-{len(frames):03d}.png')
                    frames.append(dict(tick=tick, player=state['player']))
            (output / f'{variant}.json').write_text(json.dumps(frames, indent=2))
            browser.close()
            return frames
        if bus:
            x, y, z, a = page.evaluate('study.busPose()')
            c, s = math.cos(a), math.sin(a)
            for t in range(9 if hd else 13):
                offset = 1.55 - .045 * t
                cam = [x + 11.4*c + offset*s, y + 11.4*s - offset*c, z + 1.6,
                       x + 5*c, y + 5*s, z + 1.72]
                state = page.evaluate('c => study.view(c)', cam)
                if (state['width'], state['height']) != (width, height):
                    raise RuntimeError('Unexpected internal resolution')
                page.screenshot(path=output / f'bus-{variant}-{t}.png')
                if errors or not state['webgpu'] or state['motionAA'] != (variant == 'play'):
                    raise RuntimeError((t, errors[:2]))
            browser.close()
            if hd:
                stroke_gaps(output / f'bus-{variant}-0.png')
                return [x, y, z, a]
            delta = rail_motion(output / f'bus-{variant}-{t}.png' for t in range(13))
            print(variant, 'mean absolute rail luminance change per frame', round(delta, 3))
            return [x, y, z, a]
        frames = []
        ticks = (0, 60, 90, 100, 102, 104, 106, 108, 110, 112, 120, 132, 144, 160, 180, 210, 240, 300, 400, 500)
        for tick in ticks:
            state = page.evaluate('t => study.passage(t)', tick)
            if tick in (0, 100, 108, 112, 144, 240, 500):
                page.screenshot(path=output / f'{variant}-{tick}.png')
            if errors or not state['webgpu'] or state['level'] != 2:
                raise RuntimeError((tick, errors[:2]))
            frames.append(dict(tick=tick, player=state['player'], indices=state['indices'],
                               mirror=state['shopReflection'], pending=state['queuedUploads']))
        (output / f'{variant}.json').write_text(json.dumps(frames, indent=2))
        browser.close()
        return frames


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    parser.add_argument('--bus', action='store_true', help='Compare spatial and temporal AA')
    parser.add_argument('--bus-hd', action='store_true', help='Native 720p bus sweep, no temporal AA')
    parser.add_argument('--drive', choices=['base', 'play'], help='Rivera at 30 Hz, play enables TAA')
    parser.add_argument('--motion', action='store_true', help='Default WebGPU AA, lateral bus sweep and keyboard drive')
    parser.add_argument('--parapet', choices=['base', 'play'], help='Ta-Ta from Rivera, compatible or regular Play')
    args = parser.parse_args()
    if args.parapet:
        capture(args.output, args.parapet, parapet=True)
        raise SystemExit(0)
    if args.motion:
        capture(args.output, 'play', motion=True)
        review_motion(args.output)
        raise SystemExit(0)
    if args.drive:
        capture(args.output, args.drive, drive=True)
        raise SystemExit(0)
    if args.bus_hd:
        capture(args.output, 'base', bus=True, hd=True)
        raise SystemExit(0)
    if args.bus:
        if capture(args.output, 'base', True) != capture(args.output, 'play', True):
            raise RuntimeError('Different bus positions')
        raise SystemExit(0)
    control = capture(args.output, 'base')
    play = capture(args.output, 'play')
    if [f['player'] for f in control] != [f['player'] for f in play]:
        raise RuntimeError('Different vehicle states')
    for frames in (control, play):
        print('Mean indices', sum(f['indices'] for f in frames) / len(frames),
              'mirror frames', sum(bool(f['mirror']) for f in frames))
