"""Record a deterministic van drive from a web source tree into an isolated output."""
import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
import sys

from PIL import Image, ImageStat

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from visual import serve, sync_playwright

ROUTES = {
    'north': ([-42, 129, 2.219], 14, 'clear'),
    'rivera': ([-152, 165.75, .559], 16, 'wet'),
}

# Keyboard input at 30 Hz. Draw every third step and retain real chase-camera
# damping. As in motion-replay.py, avoid six test-only probe faces per frame.
HOOK = """
    driveFleet(first,pose,hour,weather) {
      if(first) {
        setWeather(weather,hour);
        selectMode('car');
        car.mesh.visible=true;
        car.place(...pose);
        input.keys.add('KeyW');
        for(let j=0;j<42;j++) car.update(1/30,input);
      }
      if(car.v>12) input.keys.delete('KeyW');
      for(let j=0;j<2;j++) {
        car.update(1/30,input);
        car.applyCamera(camera,1/30);
        elapsed+=1/30;
        lights.update(elapsed);
        traffic.update(1/30,elapsed,camera.position);
      }
      frame(1/30);
      return {pose:[car.pos.x,car.pos.y,car.heading,car.v],
        camera:[camera.position.toArray(),camera.quaternion.toArray()],
        render:renderer.info.render, wet:!!car.wet};
    },
"""


def bundle(root):
    root.mkdir(parents=True, exist_ok=True)
    for file in Path('public').resolve().iterdir():
        if file.name != 'app.js' and not (root/file.name).exists():
            (root/file.name).symlink_to(file)
    src = Path('src/main.js').read_text()
    for old, new in [('window.app = {', 'window.app = {'+HOOK),
                     ('probe(renderer,camera,scene.environment,TEST_MODE', 'probe(renderer,camera,scene.environment,false'),
                     ('TEST_MODE || cut ? 10 : dt', 'cut ? 10 : dt'), ('jump || TEST_MODE);', 'jump);')]:
        assert src.count(old) == 1
        src = src.replace(old, new)
    subprocess.run(['../node_modules/.bin/esbuild', '--bundle', '--minify', '--format=iife',
                    '--define:import.meta.url=location.href', '--target=es2020',
                    '--outfile='+str(root/'app.js')], input=src, text=True, cwd='src', check=True)


def capture(page, key, path, errors):
    start, hour, weather = ROUTES[key]
    path.mkdir(exist_ok=True, parents=True)
    rows = []
    for i in range(22):
        stats, image = page.evaluate("""a=>[app.driveFleet(...a),
            document.querySelector('#app canvas').toDataURL('image/png')]""",
            [i == 0, start, hour, weather])
        assert not errors, errors[:2]
        assert stats['wet'] == (weather == 'wet')
        file = path/f'{i:04}.png'
        file.write_bytes(base64.b64decode(image.split(',')[1]))
        with Image.open(file) as im:
            assert im.size == (1280, 720)
            assert ImageStat.Stat(im.convert('L')).stddev[0] > 5
        rows.append(stats)
        print(key, i, stats['pose'], stats['render'], flush=True)
    assert all(r['pose'][3] > 0 for r in rows), 'Vehicle blocked'
    files = page.evaluate("""()=>performance.getEntriesByType('resource')
        .filter(e=>e.name.includes('/models/buceo/'))
        .map(e=>[e.name.split('/').pop(),e.encodedBodySize])""")
    if page.evaluate('!!window.FLEET_FILES'):
        assert len(files) == 7 and all(f.endswith('.bin') for f, size in files)
    (path/'frames.json').write_text(json.dumps(dict(fps=10, weather=weather, hour=hour,
        width=1280, frames=rows, flags='van', downloads=files), indent=2)+'\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    parser.add_argument('route', choices=ROUTES)
    args = parser.parse_args()
    root = args.output.resolve()/'app'
    assert root != Path('public').resolve()
    bundle(root)
    with serve(root) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width': 1280, 'height': 720})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error'
                or 'reverting to lower detail' in m.text or 'retrying uncompressed' in m.text else None)
        page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)
        page.set_default_timeout(340000)
        page.add_init_script("""let seedVisual=42;
            Math.random=()=>((seedVisual=(Math.imul(1664525,seedVisual)+1013904223)>>>0)/4294967296);""")
        page.goto(url+'?test=1&quality=ultra&traffic=12&people=15&vehicle=van&hour=14', wait_until='commit')
        page.wait_for_function('window.appReady===true')
        capture(page, args.route, args.output/args.route, errors)
        browser.close()
