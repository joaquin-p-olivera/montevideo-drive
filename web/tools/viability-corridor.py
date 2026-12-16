"""Drive a continuous out-and-back route through a certified regional GLB package."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from visual import serve


WEB = Path(__file__).resolve().parents[1]


def run(world, route, speed, count):
    # Bundle the current regional adapter next to the test in a temporary root.
    # Do not overwrite an existing artifact or add data to the public game.
    with TemporaryDirectory() as temp:
        root = Path(temp)
        (root / 'assets').symlink_to((world / 'assets').resolve(), target_is_directory=True)
        # DE starts at tiles[0]. Put the route's first centre first only in
        # this temporary copy to avoid fetching an unrelated neighbourhood.
        samples = json.loads(route.read_text())
        first = next((s['tile'] for s in samples if s.get('sample') == 'center'), None)
        catalog = json.loads((world / 'world.json').read_text())
        catalog['tiles'].sort(key=lambda t: t['id'] != first)
        if not first or not catalog['tiles'] or catalog['tiles'][0]['id'] != first:
            raise ValueError('Missing first route center in catalog')
        (root / 'world.json').write_text(json.dumps(catalog))
        shutil.copyfile(WEB / 'lab/index.html', root / 'index.html')
        subprocess.run([WEB / 'node_modules/.bin/esbuild', '--bundle', '--format=esm',
                        '--target=es2022', '--outfile=' + str(root / 'lab.js')],
                       cwd=WEB, text=True, check=True, input="""
            import './src/world/regional-lab.mjs';
            import {runCorridor} from './tools/viability-corridor.mjs';
            window.testCorridor = params => runCorridor(window.regionalLab, params);
        """)
        with serve(root) as url, sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
            page = browser.new_page(viewport={'width': 960, 'height': 600})
            errors = []
            page.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status >= 400 else None)
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(url + '?test=1')
            page.wait_for_function("""window.regionalLab ||
                document.querySelector('#status').textContent.startsWith('Error')""")
            if not page.evaluate('!!window.regionalLab'):
                raise RuntimeError(page.inner_text('#status'))
            report = page.evaluate('params => testCorridor(params)', {
                'samples': samples, 'speed': speed, 'count': count})
            browser.close()
            if errors:
                raise RuntimeError(errors)
            return dict(report, server='localhost', renderer='Chromium SwiftShader')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--world', type=Path, required=True, help='world.json and assets/ directory')
    parser.add_argument('--route', type=Path, required=True, help='urban-route.json')
    parser.add_argument('--speed', type=float, default=32, help='meters per second')
    parser.add_argument('--centers', type=int, help='prefix of the route (default all)')
    args = parser.parse_args()
    print(json.dumps(run(args.world, args.route, args.speed, args.centers), indent=2))
