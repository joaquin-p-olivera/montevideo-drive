"""Measure repeatable PC Ultra driving views along Solano López."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
from statistics import mean
from urllib.parse import urlencode

from visual import serve, sync_playwright

# Two-way centreline samples from props.network. Offset 1.7 m to the right.
STATIONS = [('Verdi', -20.05, 97.16), ('Rivera', -68.02, 161.62),
            ('Asamblea', -142.39, 261.55)]

# Drain the previous commands outside the sample. A one-pixel readback
# serializes frames, so syncedMs is a diagnostic and NOT a displayed FPS.
MEASURE = """({pose, frames, sim}) => {
    const gl = document.querySelector('#app canvas').getContext('webgl2');
    const pixel = new Uint8Array(4);
    const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const start = app.drive(...pose, 1);
    sync();
    const samples = [];
    for (let i=0; i<frames; i++) {
        const t = performance.now();
        app.render();
        const submitMs = performance.now() - t;
        sync();
        const syncedMs = performance.now() - t;
        const {calls, triangles} = app.info();
        if (gl.isContextLost() || !(calls > 0 && triangles > 0)) throw Error('Invalid frame');
        if ((document.documentElement.dataset.trafficSim || 'js') !== sim)
            throw Error('Unexpected traffic backend');
        const cpu=app.timings().cpu;
        const passes=cpu?.passes;
        samples.push({calls, triangles, submitMs, syncedMs, cpu:cpu?.lastMs ?? null,
            passes:passes ? {cpuMs:passes.lastMs, calls:passes.calls, triangles:passes.triangles} : null});
    }
    return {start, end: app.onFoot().car, samples};
}"""


def summary(rows):
    def stats(values):
        values = sorted(values)
        return dict(mean=round(mean(values), 3), p50=values[(len(values)-1)//2],
                    p95=values[math.ceil(len(values)*.95)-1])
    result = {k: stats(r[k] for r in rows) for k in ('calls','triangles','submitMs','syncedMs')}
    if all(r['cpu'] for r in rows):
        result['cpu'] = {k: stats(r['cpu'][k] for r in rows) for k in rows[0]['cpu']}
    return result


def run(args):
    root = args.public.resolve()
    query = dict(test=1, stats=1, quality='ultra', hour=12, weather='clear', physics='rapier',
                 traffic=args.traffic, people=160, trafficSim=args.sim, vehicle=args.vehicle)
    if args.sim == 'wasm' and not (root / 'traffic.wasm').exists():
        raise RuntimeError('Missing traffic.wasm. Run npm run build:traffic first.')
    report = dict(query=query, frames=args.frames, seed=42, views={},
                  bundleSha256=hashlib.sha256((root / 'app.js').read_bytes()).hexdigest())
    errors = []
    with serve(root) as url, sync_playwright() as pw:
        flags = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] if args.software else []
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=flags)
        report['chromium'] = browser.version
        page = browser.new_page(viewport=dict(width=args.width, height=round(args.width*9/16)),
                                screen=dict(width=1920, height=1080), device_scale_factor=1)
        page.set_default_timeout(240000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status>=400 else None)
        page.add_init_script("""let seedSolano=42;
          Math.random=()=>((seedSolano=(Math.imul(1664525,seedSolano)+1013904223)>>>0)/4294967296);""")
        page.goto(url + '?' + urlencode(query), wait_until='commit')
        page.wait_for_function("window.appReady && document.documentElement.dataset.trafficSim !== 'loading'")
        page.wait_for_load_state('networkidle')
        report['display'] = page.evaluate("""vehicle => {
            const gl=document.querySelector('#app canvas').getContext('webgl2');
            const ext=gl.getExtension('WEBGL_debug_renderer_info');
            const {width,height,scale}=app.timings();
            if (document.documentElement.dataset.vehicle !== vehicle ||
                document.documentElement.dataset.physics !== 'rapier' || !app.navigation ||
                document.querySelector('#quality').value !== 'ultra' || document.querySelector('#diagnostics').hidden)
                throw Error('Expected PC Ultra + Rapier + diagnostics');
            return {width,height,scale,renderer:ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown'};
        }""", args.vehicle)
        print(report['display'], flush=True)
        for direction, sign in [('norte', 1), ('sur', -1)]:
            for name, x, y in STATIONS[::sign]:
                pose = [x + sign*1.36, y + sign*1.02, math.atan2(.8*sign, -.6*sign)]
                key = name + '-' + direction
                view = page.evaluate(MEASURE, dict(pose=pose, frames=args.frames, sim=args.sim))
                report['views'][key] = dict(pose=pose, **view)
                print(key, summary(view['samples']), flush=True)
        browser.close()
    if errors:
        raise RuntimeError(errors)
    report['summary'] = summary([s for v in report['views'].values() for s in v['samples']])
    args.output.write_text(json.dumps(report, indent=2) + '\n')
    print(report['summary'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--public', type=Path, default=Path('public'))
    parser.add_argument('--software', action='store_true', help='Force SwiftShader')
    parser.add_argument('--width', type=int, default=1280)
    parser.add_argument('--frames', type=int, default=10, help='Measured frames per station and heading')
    parser.add_argument('--sim', choices=['js','wasm'], default='js')
    parser.add_argument('--traffic', type=int, default=12)
    parser.add_argument('--vehicle', choices=['sedan','suv','van','hatch'], default='sedan')
    args = parser.parse_args()
    if args.frames <= 0 or args.width <= 0 or args.traffic < 0:
        parser.error('Expected positive dimensions and frames, nonnegative traffic')
    run(args)
