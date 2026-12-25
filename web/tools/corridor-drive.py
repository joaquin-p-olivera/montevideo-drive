"""Exercise a built corridor using the real browser loader, then verify cleanup.

The camera advances by distance rather than simulated time. Intervals include
Playwright and SwiftShader. They do not predict FPS in a live drive.
"""
import argparse
import csv
from io import StringIO
from itertools import groupby
import json
import math
import os
from pathlib import Path
from time import monotonic

from visual import serve, sync_playwright

PUBLIC = Path(__file__).resolve().parents[1] / 'public'
STEP = """async ([meters, reverse, render]) => {
    await new Promise(requestAnimationFrame);
    await corridor.go(meters, reverse, render);
    return corridor.snapshot();
}"""


def sector(position, grid):
    x, y = (math.floor((v-a)/grid['tileSizeMeters']) for v, a in zip(position, grid['anchor']))
    return f'x{x}_y{y}'


def samples(page, grid, length, step):
    # Trace the driven lane, not the road centreline. On a diagonal the
    # right lane clips one sector for just 60 cm. Include its midpoint.
    points = page.evaluate("""() => {
        const points=[];
        for(let s=0;s<corridor.length;s+=.25) {
            const {x,y}=corridor.point(s);
            points.push([s,x,y]);
        }
        return points;
    }""")
    count = math.ceil(length / step)
    distances = {i * length / count for i in range(count)} | {length}
    for _, group in groupby(points, lambda p: sector(p[1:], grid)):
        segment = list(group)
        distances.add((segment[0][0]+segment[-1][0])/2)
    return sorted(distances)


def traverse(page, args):
    page.wait_for_function('!!window.corridor')
    length = page.evaluate('corridor.length')
    if not math.isfinite(length) or length <= 0:
        raise ValueError('Invalid corridor length')
    # Identical targets in reverse, including an exact sample at both ends.
    world = args.public / 'corredor'
    grid = json.loads((world / 'world.json').read_text())['grid']
    route = json.loads((world / 'route.json').read_text())
    if not math.isclose(route['length'], length, abs_tol=.5):
        raise ValueError('Route and game length disagree')
    outbound = samples(page, grid, length, args.step)
    reviewed = set()
    measured, estimated = set(), set()
    peak_close = 0
    peak_payload = 0
    owners = []
    crossings = []
    holds = 0
    previous = None
    try:
        for reverse, targets in [(False, outbound), (True, outbound[-2::-1])]:
            visited = set()
            for i, meters in enumerate(targets):
                render = i % args.render_every == 0 or i == len(targets)-1
                deadline = monotonic()+60
                while True:
                    state = page.evaluate(STEP, [meters, reverse, render])
                    stream = state['stream']
                    if args.street_facades:
                        measured.update(stream['measuredBuildings'])
                        estimated.update(stream['estimatedBuildings'])
                        peak_close = max(peak_close, stream['closeWalls'])
                        if stream['streetFallbacks'] or stream['estimateFallbacks']:
                            raise RuntimeError('Unexpected street fallback')
                    if args.regional or args.street_facades:
                        reviewed.update(stream.get('reviewedBuildings', []))
                        payload = stream.get('reviewedBytes', 0) + stream['residentAndReservedBytes']
                        if payload > 32*1024**2:
                            raise RuntimeError('Combined corridor budget exceeded')
                        peak_payload = max(peak_payload, payload)
                    if stream['missing'] or stream['errors']:
                        raise RuntimeError((meters, stream['owner'], stream['errors']))
                    if not state['blocked'] and state['groundReady']:
                        break
                    if previous and previous != (state['east'], state['north']):
                        raise RuntimeError(('Moved while waiting for layers', previous, meters))
                    holds += 1
                    if monotonic() > deadline:
                        raise TimeoutError((meters, stream['owner'], stream['pending']))
                if not math.isclose(state['progress'], meters, abs_tol=.5):
                    raise RuntimeError(('Unexpected progression', meters, state['progress']))
                position = state['east'], state['north']
                if not all(map(math.isfinite, position)) or (
                        previous and math.dist(position, previous) > args.step+3):
                    raise RuntimeError(('Position jumped', previous, position))
                previous = position
                tile = stream['owner']
                if tile != sector(position, grid) or not stream['driveReady']:
                    raise RuntimeError(('Unprotected crossing', meters, tile, position))
                visited.add(tile)
                if owners and owners[-1] != tile:
                    crossings.append(dict(tile=tile, meters=round(meters, 1),
                                          reverse=reverse, ready=stream['ready']))
                if not owners or owners[-1] != tile:
                    owners.append(tile)
                if args.shots and meters in (0, length):
                    name = 'return' if reverse else 'start' if meters == 0 else 'turn'
                    page.screenshot(path=args.shots / (name+'.png'))
            skipped = set(route['tiles']) - visited
            if skipped:
                raise RuntimeError(('Skipped route sectors', skipped))
        metrics = state['metrics']
        raw = page.evaluate('corridor.csv()')
        row = list(csv.DictReader(StringIO(raw)))[-1]
        if len(set(owners)) < 2 or owners != owners[::-1]:
            raise RuntimeError(('No round trip', owners))
        if metrics['crossings'] != len(crossings) or int(row['cruces']) != len(crossings):
            raise RuntimeError(('Crossing counters do not match', metrics, crossings))
        if (metrics['groundReadyCrossings'] != len(crossings) or
                metrics['driveReadyCrossings'] != len(crossings) or
                metrics['readyCrossings'] != sum(c['ready'] for c in crossings)):
            raise RuntimeError(('Readiness counters do not match', metrics, crossings))
        if not metrics['downloads'] or not metrics['downloadBytes'] or not metrics['peakMemoryBytes']:
            raise RuntimeError(('No real layers observed', metrics))
        if not metrics['frames'] or not metrics['p95Ms']:
            raise RuntimeError(('No frame interval recorded', metrics))
    finally:
        after = page.evaluate('async () => { await corridor.close(); return corridor.snapshot().stream; }')
    if (after['pending'] or after['loaded'] or after['residentAndReservedBytes'] or
            after['disposed'] < after['completed'] or
            any(value for key, value in after['memory'].items() if key != 'peak')):
        raise RuntimeError(('Resources retained after close', after))
    if args.regional and not reviewed:
        raise RuntimeError('No reviewed building mounted along the route')
    if args.street_facades and not (measured or estimated):
        raise RuntimeError('No street facade mounted along the route')
    return dict(peakCloseWalls=peak_close, measuredBuildings=sorted(measured), estimatedBuildings=sorted(estimated),
                reviewedBuildings=sorted(reviewed), peakCombinedBytes=peak_payload,
                distanceMeters=2*length, steps=2*(len(outbound)-1), renderEvery=args.render_every,
                heldSteps=holds, owners=owners, crossings=crossings, metrics=metrics,
                csvRows=len(raw.splitlines())-1,
                closed=dict(disposed=after['disposed'], layers=after['memory']['layers'],
                            pending=len(after['pending']), bytes=after['memory']['bytes']))


def rehearsal(page):
    """Accelerate the guided clock, exercising both directions and layer churn."""
    page.wait_for_function('!!window.corridor')
    try:
        for _ in range(27001):
            result = page.evaluate("""async () => {
                await new Promise(requestAnimationFrame);
                return corridor.simulate();
            }""")
            if result['stream']['errors'] or not result['stream']['driveReady']:
                raise RuntimeError(('Missing layer during rehearsal', result['stream']['errors']))
            if result['finished']:
                break
        m = result['metrics']
        if (not result['finished'] or not 900 <= m['seconds'] < 900.04
                or m['lap'] < 5 or m['crossings'] != m['driveReadyCrossings']
                or m['crossings'] < 36):
            raise RuntimeError(('Incomplete rehearsal', m))
        raw = page.evaluate('corridor.csv()')
        rows = list(csv.DictReader(StringIO(raw)))
        if {row['regreso'] for row in rows} != {'0','1'} or rows[-1]['prueba_15_min'] != '1':
            raise RuntimeError('Missing guided direction or duration in report')
        return dict(simulatedSeconds=m['seconds'], legs=m['lap'], crossings=m['crossings'],
                    complete=m['readyCrossings'], held=m['blocks'], peakLayerBytes=m['peakMemoryBytes'])
    finally:
        state = page.evaluate('async () => { await corridor.close(); return corridor.snapshot().stream; }')
        if state['loaded'] or state['pending'] or state['memory']['bytes']:
            raise RuntimeError('Layers retained after rehearsal')


def play(page):
    # Real game loop, outside the controlled camera API.
    page.locator('#play').click()
    page.keyboard.down('w')
    try:
        page.wait_for_function("parseFloat(document.querySelector('#speed').textContent)>0")
    finally:
        page.keyboard.up('w')
    speed = page.locator('#speed').text_content()
    page.keyboard.press('g')
    page.locator('#guide[aria-pressed="true"]').wait_for()
    page.keyboard.press('F3')
    page.locator('#stats').wait_for()
    page.keyboard.press('F3')
    page.locator('#stats').wait_for(state='hidden')
    with page.expect_download() as download:
        page.locator('#csv').click()
    rows = list(csv.DictReader(StringIO(download.value.path().read_text(encoding='utf-8-sig'))))
    if not rows or not int(rows[-1]['intervalos']) or not int(rows[-1]['glb_bytes']):
        raise RuntimeError(('Missing live session in CSV', rows))
    return dict(speedKmh=speed, guided=True, stats=True, csv=download.value.suggested_filename)


def run(args):
    if not 0 < args.step <= 50 or args.render_every < 1:
        raise ValueError('Choose a positive step up to 50 m and a positive render stride')
    if args.shots:
        args.shots.mkdir(exist_ok=True, parents=True)
    if not (args.public / 'corredor.html').is_file():
        raise ValueError('Build the web application first')
    errors = []
    with serve(args.public.resolve()) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                     args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport=dict(width=args.width, height=round(args.width*9/16)),
                                screen=dict(width=1440, height=900))
        if args.slow_network:
            client = page.context.new_cdp_session(page)
            client.send('Network.enable')
            client.send('Network.setCacheDisabled', {'cacheDisabled': True})
            client.send('Network.emulateNetworkConditions', dict(
                offline=False, latency=100, downloadThroughput=4_000_000, uploadThroughput=-1))
        page.set_default_timeout(120000)
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status >= 400 else None)
        url += 'corredor.html?stage='+args.stage
        if args.street_facades:
            url += '&regional=streets'
        elif args.regional:
            url += '&regional=1'
        try:
            page.goto(url+'&test=1')
            report = rehearsal(page) if args.rehearse else traverse(page, args)
            if args.play:
                page.set_viewport_size(dict(width=1280, height=720))
                page.goto(url)
                report['live'] = play(page)
            if errors:
                raise RuntimeError(errors)
            return dict(report, chromium=browser.version, renderer='SwiftShader',
                        server='localhost', slowNetwork=args.slow_network)
        finally:
            browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--public', type=Path, default=PUBLIC)
    parser.add_argument('--stage', choices=['S16','S17-carga','S17-luz','S17-fachadas','S17-calles','S17'], default='S17')
    parser.add_argument('--street-facades', action='store_true', help='verify lazy street-visible detail')
    parser.add_argument('--regional', action='store_true', help='check reviewed facades in the playable stream')
    parser.add_argument('--rehearse', action='store_true', help='simulate 900 s of guided driving without drawing each frame')
    parser.add_argument('--step', type=float, default=24, help='maximum metres per step')
    parser.add_argument('--width', type=int, default=640)
    parser.add_argument('--render-every', type=int, default=1, help='render only every N simulation steps')
    parser.add_argument('--shots', type=Path, help='optional screenshot directory')
    parser.add_argument('--slow-network', action='store_true',
                        help='stress prefetch at 100 ms latency and 4 MB/s with cache disabled')
    parser.add_argument('--play', action='store_true', help='also test W, guided drive, F3 and CSV download in a live game')
    print(json.dumps(run(parser.parse_args()), indent=2))
