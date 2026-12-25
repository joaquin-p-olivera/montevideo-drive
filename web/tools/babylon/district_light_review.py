"""Compare municipal cameras across daylight, darkness and wet weather."""
import argparse
import json
import os
from pathlib import Path
from time import monotonic

from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright

from migration import WEB, serve
from street_review import VIEWS

CAMERAS = {
    'rivera': VIEWS['passing'][0],
    'verdi': (-55.4, 102.4, 18.6, -60, 91.1, 20.8),
    'pereyra': VIEWS['pereyra'][0],
    'roofs': VIEWS['roofs'][0],
}
CONDITIONS = [('day', 16, 'clear'), ('wet', 16, 'wet'), ('night', 22, 'clear')]


def capture(folder, backend, daylight_only=False):
    folder.mkdir(exist_ok=True, parents=True)
    start = monotonic()
    with serve(WEB/'public') as root, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=[
            '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--enable-features=Vulkan', '--use-vulkan=swiftshader'])
        page = browser.new_page(viewport={'width': 1920, 'height': 1080})
        page.set_default_timeout(720000)
        errors = []

        def record(error):
            if len(errors) < 8:
                print(error[:1024], flush=True)
                errors.append(error[:1024])

        page.on('pageerror', lambda e: record(str(e)))
        page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)
        page.on('console', lambda m: record(m.text) if m.type == 'error' or
                any(s in m.text for s in ['GPUValidationError','Invalid CommandBuffer','WebGPU uncaptured error']) else None)
        page.goto(root + 'play.html?test=1&quality=ultra&vehicle=gt&rivera=volume&weather=clear&hour=16&fps=30&renderer=' + backend, wait_until='commit')
        page.wait_for_function('window.ready || window.failed')
        if errors or page.evaluate('!!window.failed'):
            raise RuntimeError(errors)
        page.add_style_tag(content='body>*:not(#world){display:none!important}')
        print('ready', int(monotonic()-start), flush=True)
        for label, hour, weather in (CONDITIONS[:1] if daylight_only else CONDITIONS):
            for name, pose in CAMERAS.items():
                state = page.evaluate("""async ([pose, hour, weather]) => {
                    for (const [id, value, event] of [['weather', weather, 'change'], ['hour', hour*60, 'input']]) {
                        const control = document.getElementById(id);
                        if (control.value !== String(value)) {
                            control.value = value;
                            control.dispatchEvent(new Event(event));
                        }
                    }
                    return study.view(pose);
                }""", [pose, hour, weather])
                path = folder / f'{name}-{label}.jpg'
                page.screenshot(path=path, quality=93)
                net = state['network']
                if (errors or net['errors'] or net['pending'] or not net['loaded'] or
                        state['webgpu'] != (backend == 'webgpu') or
                        (state['width'], state['height']) != (1920,1080)):
                    raise RuntimeError((errors,state))
                with Image.open(path) as image:
                    if image.size != (1920,1080) or ImageStat.Stat(image.convert('L')).stddev[0] < 4:
                        raise RuntimeError(path)
                path.with_suffix('.json').write_text(json.dumps(dict(
                    camera=pose, hour=hour, weather=weather, state=state), indent=2))
                print(path.name, int(monotonic()-start), net, flush=True)
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--backend', choices=['webgpu','webgl'], default='webgpu')
    parser.add_argument('--daylight-only', action='store_true')
    args = parser.parse_args()
    capture(args.folder, args.backend, args.daylight_only)
