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


def rib_detail(patch):
    # Across the height of a slanted rib a smooth brightness ramp is
    # expected. Measure changes in its slope to catch broken highlights.
    pixels = patch.load()
    ripple = sum(abs(pixels[x, y-1] - 2*pixels[x, y] + pixels[x, y+1])
                 for x in range(patch.width) for y in range(1, patch.height-1))
    ripple /= patch.width * (patch.height-2)
    oblique = sum(abs(pixels[x, y] - pixels[x-1, y])
                  for x in range(1, patch.width) for y in range(patch.height))
    oblique /= (patch.width-1) * patch.height
    return ripple, oblique


def review_parapet(page, output, errors, sweep=False):
    """Follow the taxi approach on Rivera, then check the ribs at six metres."""
    def point(u, v, h):
        return [-112.795 + .80541*u + .59272*v, 174.65 + .59272*u - .80541*v, h]

    poses = [-15, -9, -20, -4, 2, 6, 10]
    if sweep:
        poses.extend(range(-26, 1))
    for i, x in enumerate(poses):
        cam = point(x, -11, 18.4) + point(x+20, -10, 16.6)
        if i == 6:
            cam = point(10, -6, 18.1) + point(10, 0, 19)
        state = page.evaluate('cam => study.view(cam)', cam)
        page.screenshot(path=output / f'{i:02}.png')
        if errors or not state['webgpu'] or (state['width'], state['height']) != (960, 540):
            raise RuntimeError((i, errors[:2]))

    measure_parapet(output, poses[7:])


def measure_parapet(output, approach):
    from PIL import Image, ImageStat

    # Across a single vertical rib the light should vary little with height.
    # Check lateral contrast separately to reject a plain, featureless sheet.
    with Image.open(output / '01.png') as frame:
        patch = frame.convert('L').crop((642, 193, 731, 219))
        vertical = sum(ImageStat.Stat(patch.crop((x, 0, x+1, patch.height))).stddev[0]
                       for x in range(patch.width)) / patch.width
        ripple, oblique = rib_detail(patch)
    with Image.open(output / '06.png') as frame:
        patch = frame.convert('L').crop((130, 171, 830, 261))
        horizontal = sum(ImageStat.Stat(patch.crop((0, y, patch.width, y+1))).stddev[0]
                         for y in range(patch.height)) / patch.height
    print('Ta-Ta · mean vertical / horizontal luma deviation', round(vertical, 2), round(horizontal, 2))
    print('Ta-Ta · oblique vertical ripple / adjacent column contrast', round(ripple, 2), round(oblique, 2))

    if approach:
        # Project a fixed area of metal as we approach. The camera looks
        # along (20, 1, -1.8) in local coordinates with a 60° vertical FOV.
        # The sheet is 0.18 m off the wall, 10.82 m from the path.
        def project(x, u, h):
            along = (20*(u-x) + 10.82) / math.sqrt(401)
            side = (20*10.82 - (u-x)) / math.sqrt(401)
            depth = (along*math.sqrt(401) - 1.8*(h-18.4)) / math.sqrt(401+1.8**2)
            up = (1.8*along + math.sqrt(401)*(h-18.4)) / math.sqrt(401+1.8**2)
            scale = 270*math.sqrt(3) / depth
            return round(480+scale*side), round(270-scale*up)

        samples = []
        for i, x in enumerate(approach, 7):
            with Image.open(output / f'{i:02}.png') as frame:
                box = project(x, 17, 20.35) + project(x, 11, 19.15)
                samples.append(rib_detail(frame.convert('L').crop(box)))
        print('Ta-Ta · 27 poses, mean ripple / contrast',
              *(round(sum(values)/len(values), 2) for values in zip(*samples)))


def edge_review(page, output, errors, mode):
    """Move 6 cm per frame so history must track subpixel motion in the distance."""
    from PIL import Image, ImageChops, ImageStat

    def point(u, v, h):
        return [-112.795 + .80541*u + .59272*v, 174.65 + .59272*u - .80541*v, h]

    reference = mode == 'reference'
    size = (1920, 1080) if reference else (960, 540)
    samples = 4 if mode == 'msaa' else 1
    temporal = mode in ('normal', 'cubic', 'wide', 'integral')
    regions = dict(towers=(15, 9, 387, 146), car=(422, 279, 497, 343),
                   shops=(650, 222, 912, 317), road=(20, 325, 395, 525),
                   sheet=(646, 191, 820, 219), trim=(703, 218, 755, 227))
    previous_peaks = None
    rows = []
    for i in ([4, 6, 10] if reference else range(12)):
        x = -9 + .06*(i-4)
        cam = point(x, -11, 18.4) + point(x+20, -10, 16.6)
        state = page.evaluate('cam => study.view(cam)', cam)
        if (errors or not state['webgpu'] or state['motionAA'] != temporal
                or state['prePassSamples'] != samples or (state['width'], state['height']) != size):
            raise RuntimeError((mode, i, errors[:2], state))
        path = output / f'{mode}-{i:02}.png'
        page.screenshot(path=path)
        if errors:
            raise RuntimeError(errors[:2])
        if mode in ('cubic', 'wide', 'integral') and not page.evaluate('window.cubicCompiled'):
            raise RuntimeError('The cubic shader was not submitted to WebGPU')
        with Image.open(path) as frame:
            if frame.size != size:
                raise RuntimeError(('Canvas does not match screenshot', size, frame.size))
            gray = frame.convert('L')
        if reference:
            continue
        if mode == 'integral' and not page.evaluate('window.stableHistory && window.railShader'):
            raise RuntimeError('Expected both the history and metal coverage shaders')
        work = page.evaluate('study.work()')
        row = dict(frame=i, samples=samples, temporal=temporal, calls=work['calls'],
                   indices=work['activeIndices'], triangles=state['triangles'])
        # The trim moves within this strip. This proxy includes real motion.
        if i >= 4:
            peaks = [max(gray.getpixel((x, y)) for y in range(218, 227)) for x in range(703, 755)]
            row['meanTrimPeak'] = round(sum(peaks) / len(peaks), 3)
            if previous_peaks is not None:
                delta = sum(abs(a-b) for a, b in zip(peaks, previous_peaks))
                row['meanTrimPeakChange'] = round(delta / len(peaks), 3)
            previous_peaks = peaks
        target = output / f'reference-{i:02}.png'
        if i in (4, 6, 10) and target.exists():
            with Image.open(target) as high:
                if high.size != (1920, 1080):
                    raise RuntimeError('Expected a 1080p reference')
                ref = high.convert('L').resize(size, Image.Resampling.BOX)
            diff = ImageChops.difference(gray, ref)
            row['meanAbsoluteLumaError'] = {
                key: round(ImageStat.Stat(diff.crop(box)).mean[0], 3) for key, box in regions.items()
            }
        rows.append(row)
    if rows:
        (output / f'{mode}.json').write_text(json.dumps(rows, indent=2))


def edge_drive(page, output, errors, mode):
    """Use the same bus sweep and fixed keyboard input on each version."""
    def save(label, i, state):
        name = output / f'{mode}-{label}-{i:02}'
        page.screenshot(path=name.with_suffix('.png'))
        if (errors or not state['webgpu'] or not state['motionAA'] or state['network']['errors']
                or (state['width'], state['height']) != (960, 540)):
            raise RuntimeError((name, errors[:2], state))
        name.with_suffix('.json').write_text(json.dumps(dict(state, work=page.evaluate('study.work()'))))

    x, y, z, angle = page.evaluate('study.busPose()')
    for i in range(16):
        save('bus', i, page.evaluate('c => study.view(c)', bus_camera(x, y, z, angle, i)))
    page.evaluate('study.frame(-1,1.4,2,{x:85,y:-52.2518,heading:Math.atan(.602)})')
    page.keyboard.down('w')
    try:
        for i in range(36):
            save('road', i, page.evaluate('study.keyframe(1/30)'))
    finally:
        page.keyboard.up('w')


def bus_camera(x, y, z, angle, i):
    # Translate camera and target together, without orbiting the bus.
    c, s = math.cos(angle), math.sin(angle)
    offset = 1.55 - .021*i
    return [x+11.4*c+offset*s, y+11.4*s-offset*c, z+1.6,
            x+5*c+offset*s, y+5*s-offset*c, z+1.72]


def capture(output, variant, bus=False, hd=False, drive=False, motion=False, parapet=False, sweep=False,
            edges=None, coast=False):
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
    if edges:
        choice = 'single' if edges == 'reference' else edges
        suffix = '&quality=ultra&fps=30&hour=12&weather=clear&edges=' + choice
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
        if drive or motion or parapet or edges:
            width, height = 960, 540
        if edges == 'reference':
            width, height = 1920, 1080
        page = browser.new_page(viewport=dict(width=width, height=height))
        page.set_default_timeout(900000)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.on('requestfailed', lambda req: errors.append(f'{req.url} {req.failure}'))
        page.on('console', console)
        if edges in ('cubic', 'wide', 'integral'):
            page.add_init_script('''if (window.GPUDevice) {
                const compile = GPUDevice.prototype.createShaderModule;
                GPUDevice.prototype.createShaderModule = function(spec) {
                    if (spec.code.includes('let priorPixel') && spec.code.includes('let hx0')) {
                        window.cubicCompiled = true;
                    }
                    if (spec.code.includes('let transient') && spec.code.includes('let swing')) {
                        window.stableHistory = true;
                    }
                    if (spec.code.includes('visibleRail')) window.railShader = true;
                    return compile.call(this, spec);
                };
            }''')
        page.goto(root + 'play.html?test=1' + suffix, wait_until='commit')
        page.wait_for_function('window.ready || window.failed')
        if errors or page.evaluate('!!window.failed'):
            raise RuntimeError(errors[:2])
        page.locator('#start').click()
        page.add_style_tag(content='body>*:not(#world){display:none!important}')
        if edges:
            review = edge_drive if coast else edge_review
            review(page, output, errors, edges)
            browser.close()
            return
        if parapet:
            review_parapet(page, output, errors, sweep)
            browser.close()
            return
        if motion:
            def check(state):
                if errors or not state['webgpu'] or not state['motionAA']:
                    raise RuntimeError(('Default WebGPU Play failed', errors[:2]))
                if (state['width'], state['height']) != (width, height):
                    raise RuntimeError('Unexpected internal resolution')

            x, y, z, angle = page.evaluate('study.busPose()')
            for i in range(15):
                cam = bus_camera(x, y, z, angle, i)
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
    parser.add_argument('--sweep', action='store_true', help='Add the 27-position approach to --parapet')
    parser.add_argument('--edges', choices=['reference', 'normal', 'single', 'msaa', 'cubic', 'wide', 'integral'],
                        help='Rivera edge study. Capture reference first into the same directory.')
    parser.add_argument('--coast', action='store_true', help='Use the bus and Rambla route for --edges')
    args = parser.parse_args()
    if args.coast and args.edges not in ('normal', 'integral'):
        parser.error('--coast requires --edges normal or --edges integral')
    if args.sweep and not args.parapet:
        parser.error('--sweep requires --parapet')
    if args.edges:
        capture(args.output, 'play', edges=args.edges, coast=args.coast)
        raise SystemExit(0)
    if args.parapet:
        capture(args.output, args.parapet, parapet=True, sweep=args.sweep)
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
