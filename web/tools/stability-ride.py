"""Measure image stability in a deterministic subpixel pan of desktop Ultra."""
import argparse
from base64 import b64decode
from hashlib import sha256
from importlib import import_module
from io import BytesIO
import json
import math
import os
from pathlib import Path
from statistics import median

import numpy as np
from PIL import Image
from visual import CAMERAS, serve, sync_playwright

game = import_module('compare-ultra').game
SNAP = """pose => {
    const scene = window.__scene, original = scene.onBeforeRender;
    let camera;
    scene.onBeforeRender = function(renderer, s, cam, target) {
        original.apply(this, arguments);
        if (cam.fov === 60 && cam.far === 6000 && !cam.isArrayCamera)
            camera = cam.matrixWorld.toArray();
    };
    try { app.view(...pose); } finally { scene.onBeforeRender = original; }
    const canvas = document.querySelector('#app canvas');
    const {calls, triangles} = app.info();
    if (!camera || !calls || !triangles || canvas.getContext('webgl2').isContextLost())
        throw Error('Missing game camera or WebGL counters');
    return {camera, calls, triangles, png:canvas.toDataURL().split(',')[1]};
}"""


def poses(key, frames, height):
    x, y, _, u, v, _ = CAMERAS[key]
    # app.view uses absolute heights. Place the eye below ground so the
    # drone clamps to a fixed local eye height after computing pitch.
    yaw = math.atan2(v-y, u-x)
    focal = height / (2 * math.tan(math.pi/6))
    for i in range(frames):
        angle = yaw + i * .65 / focal
        yield [x, y, 0, x+math.cos(angle), y+math.sin(angle), 0]


def sample(image, transform):
    # Pixel centres in Pillow's transform convention have half-integer coordinates.
    coeffs = (transform / transform[2, 2]).ravel()[:8]
    return np.asarray(image.transform(image.size, Image.Transform.PERSPECTIVE, coeffs,
                                      Image.Resampling.BILINEAR), dtype=float)[5:-5, 5:-5]


def measure(prev, current, a, b):
    """Register both views to the same intermediate rays without using scene depth."""
    w, h = current.size
    f = h / (2 * math.tan(math.pi/6))
    k = np.array([[f, 0, -w/2], [0, -f, -h/2], [0, 0, -1]])
    if a[12:15] != b[12:15] or a == b:
        raise ValueError('Expected different orientations at a fixed camera position')
    left, right = [np.reshape(m, (4, 4)).T[:3, :3] @ np.linalg.inv(k) for m in (a, b)]
    # The mean ray is the same world direction for both frames. Warp each
    # image once, avoiding the asymmetric smoothing of a one-sided warp.
    mid = (left + right) / 2
    delta = np.abs(sample(prev, np.linalg.solve(left, mid)) -
                   sample(current, np.linalg.solve(right, mid)))
    raw = np.asarray(current, dtype=float)[5:-5, 5:-5]
    contrast = sum(np.abs(np.diff(raw, axis=axis)).mean() for axis in (0, 1))/2
    return dict(residual=float(delta.mean()), over12Pct=float((delta > 12).mean()*100),
                contrast=float(contrast))


def capture(page, out, args, key, reference, control):
    out.mkdir(exist_ok=True, parents=True)
    rows = []
    height = round(args.width*9/16)
    for i, pose in enumerate(poses(key, args.frames, height)):
        row = page.evaluate(SNAP, pose)
        image = Image.open(BytesIO(b64decode(row.pop('png')))).convert('RGB')
        if image.size != (args.width, height) or np.asarray(image).std() < 5:
            raise RuntimeError(f'Empty or mis-sized capture at {key} {i}')
        path = out/f'{i:03}.png'
        image.save(path)
        if reference and row['camera'] != reference[i]['camera']:
            raise RuntimeError(f'Camera mismatch at {key} {i}')
        gray = image.convert('L')
        # Omit the cut and first moving frame, which seeds temporal history.
        if i >= 3:
            row.update(measure(previous, gray, rows[-1]['camera'], row['camera']))
            if control:
                with Image.open(control/path.name) as base:
                    diff = np.abs(np.asarray(base.convert('L'), dtype=float)-np.asarray(gray))
                row.update(aoDelta=float(diff.mean()), aoOver12Pct=float((diff > 12).mean()*100))
        previous = gray
        rows.append(row)
        print(out.name, key, i, row.get('residual', 'warmup'), flush=True)
    summary = {field:median(r[field] for r in rows[3:]) for field in rows[-1] if field != 'camera'}
    print(out.name, key, summary, flush=True)
    return dict(summary=summary, frames=rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    parser.add_argument('--public', type=Path, default=Path('public'))
    parser.add_argument('--shots', choices=CAMERAS, nargs='+', default=['rivera', 'porton'])
    parser.add_argument('--width', type=int, default=480)
    parser.add_argument('--frames', type=int, default=8)
    parser.add_argument('--ao', action='store_true')
    args = parser.parse_args()
    if args.width < 320 or args.frames < 5:
        parser.error('Need at least 320 px and 5 frames')
    args.out.mkdir(exist_ok=True, parents=True)
    app = args.public/'app.js'
    query = dict(test=1, quality='ultra', taa=1, hour=12.25, weather='clear', traffic=0, people=0)
    variants = {'reference':dict(stableTaa=0, stableLines=0, grassAhead=0), 's15':{}}
    if args.ao:
        variants['ao'] = dict(aoBudget=1)
    with serve(args.public.resolve()) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                   args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        results = {}
        report = dict(chromium=browser.version, width=args.width, sha256=sha256(app.read_bytes()).hexdigest(),
                      variants=results)
        try:
            for name, flags in variants.items():
                with game(browser, url, args.width, query | flags) as page:
                    active = page.evaluate('app.variants()')
                    expected = {k:name != 'reference' for k in variants['reference']}
                    expected['aoBudget'] = name == 'ao'
                    if any(active.get(k) != v for k, v in expected.items()):
                        raise RuntimeError(f'Expected {expected}, got {active}')
                    shots = {}
                    results[name] = dict(query=query | flags, flags=active, shots=shots)
                    for key in args.shots:
                        ref = results['reference']['shots'].get(key, {}).get('frames')
                        control = args.out/key/'s15' if name == 'ao' else None
                        shots[key] = capture(page, args.out/key/name, args, key, ref, control)
                if sha256(app.read_bytes()).hexdigest() != report['sha256']:
                    raise RuntimeError('Build changed while capturing')
                (args.out/'stability.json').write_text(json.dumps(report, indent=2)+'\n')
        finally:
            browser.close()


if __name__ == '__main__':
    main()
