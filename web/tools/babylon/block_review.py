"""Capture the same driving inputs in the normal and opt-in Rivera clients."""
import argparse
import json
import os
from pathlib import Path

from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright

from migration import WEB, serve

STILLS = [('noon', 12, 'clear', 72), ('turn', 12, 'clear', 183),
          ('evening', 18.5, 'clear', 132), ('night', 21.5, 'clear', 84),
          ('wet', 16, 'wet', 64)]
TRACK = [(f'f{i:03}', 12, 'clear', i * 10) for i in range(41)]


def capture(folder, motion, block):
    folder.mkdir(exist_ok=True, parents=True)
    width, height = (1280, 720) if motion else (1920, 1080)
    with serve(WEB / 'public') as root, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=[
            '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--enable-features=Vulkan', '--use-vulkan=swiftshader'])
        page = browser.new_page(viewport={'width': width, 'height': height})
        page.set_default_timeout(720000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text[:600]) if m.type == 'error' else None)
        page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)
        query = 'test=1&renderer=webgpu&quality=ultra&vehicle=gt&weather=clear&hour=12&fps=30'
        if block:
            query += '&rivera=block'
        page.goto(root + 'play.html?' + query, wait_until='commit')
        page.wait_for_function('window.ready || window.failed')
        if errors or page.evaluate('!!window.failed'):
            raise RuntimeError(errors)
        page.add_style_tag(content='body>*:not(#world){display:none!important}')
        for name, hour, weather, tick in TRACK if motion else STILLS:
            state = page.evaluate("""async ([hour,weather,tick])=>{
              for(const [id,value,event] of [['weather',weather,'change'],['hour',hour*60,'input']]){
                const control=document.getElementById(id);
                if(control.value!==String(value)){
                  control.value=value;
                  control.dispatchEvent(new Event(event));
                }
              }
              return study.frame(-1,tick/60,2);
            }""", [hour, weather, tick])
            path = folder / (name + '.jpg')
            page.screenshot(path=path, quality=92 if motion else 95)
            if errors:
                raise RuntimeError(errors)
            if not state['webgpu'] or (state['width'], state['height']) != (width, height):
                raise RuntimeError(state)
            path.with_suffix('.json').write_text(json.dumps(dict(
                hour=hour, weather=weather, tick=tick, block=block, state=state), indent=2))
            print(name, state['player']['distance'], state['network'], flush=True)
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    parser.add_argument('mode', choices=['motion', 'stills'])
    parser.add_argument('--block', action='store_true')
    args = parser.parse_args()
    capture(args.folder, args.mode == 'motion', args.block)
