"""Deterministic desktop controls. Use --private only for local inspection."""
import argparse
import base64
import json
import logging
import os
from pathlib import Path
import sys

from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from visual import serve

# x east, y north, height above terrain, target xyz.
POSES = {
    'display': [-111.8, 183.25, 1.64, -103.8, 181.45, 1.97],
    'rivera': [-118.095, 183.557, 1.70, -104.757, 187.815, 1.7],
    'corner': [-103, 192, 1.68, -95, 182, 2.55],
    'canopy': [-80, 179, 1.55, -90, 191, 4.6],
    'avenue': [-103, 194, 1.75, -90.9, 201.1, 3.75],
    'wet': [-96, 196, 1.6, -104, 181, 2.35],
    'night': [-103, 192, 1.68, -95, 182, 2.55],
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('out', type=Path)
    parser.add_argument('--public', type=Path, default=Path('public'))
    parser.add_argument('--private', type=Path)
    parser.add_argument('--lab', default='')
    parser.add_argument('--poses', nargs='+', choices=POSES, default=list(POSES))
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    if args.private:
        (args.out/".private").touch()
    with serve(args.public.resolve()) as base, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width': 960, 'height': 500})
        errors = []
        def error(msg):
            errors.append(str(msg))
            logging.error('%s', str(msg)[:800])
        page.on('console', lambda m: error(m.text) if m.type == 'error' else None)
        page.on('pageerror', error)
        page.on('response', lambda r: error(r.url) if r.status >= 400 else None)
        page.on('requestfailed', lambda r: error(r.failure))
        page.add_init_script('let seed=42;Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);')
        query = '?test=1&quality=ultra&traffic=0&people=0&hour=13&season=summer&weather=clear'
        if args.lab:
            query += '&riveraLab='+args.lab
        if args.private:
            query += '&riveraLocal=1'
            def local_file(route):
                asset = route.request.url.split('/')[-1]
                assert asset in ('display.png', 'branch.png')
                route.fulfill(path=args.private/asset)
            page.route('**/private/*.png', local_file)
        page.set_default_timeout(420000)
        page.goto(base+query, wait_until='commit')
        page.wait_for_function('window.appReady===true')
        page.wait_for_load_state('networkidle')
        assert page.locator('#quality').input_value() == 'ultra'
        assert (page.evaluate('document.documentElement.dataset.riveraLab') or '') == args.lab
        logging.info('Ready %s %s', browser.version, query)
        stats = {}
        climate = ('clear', 13)
        for name in args.poses:
            mode = 'wet' if name in ('night','wet') else 'clear'
            hour = 22 if name == 'night' else 13
            if (mode, hour) != climate:
                page.evaluate('([w,h])=>app.weather(w,h)', [mode, hour])
                climate = (mode, hour)
            data, info = page.evaluate("""pose=>{
              app.eye(...pose);
              return [document.querySelector('#app canvas').toDataURL(),app.info()];
            }""", POSES[name])
            assert not errors, errors[:2]
            path = args.out/(name+'.png')
            path.write_bytes(base64.b64decode(data.split(',')[1]))
            assert max(ImageStat.Stat(Image.open(path)).stddev) > 5 and info['calls'] > 5
            stats[name] = dict(camera=POSES[name],hour=hour,weather=mode,**info)
            logging.info('%s %s',name,info)
        browser.close()
        (args.out/'metrics.json').write_text(json.dumps(stats, indent=2)+'\n')


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    main()
