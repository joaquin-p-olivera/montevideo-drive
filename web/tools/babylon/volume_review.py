"""Replay the Buceo geometry study from the exact same survey and on-foot cameras."""
import argparse
import json
import math
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

from migration import WEB, serve
from street_review import VIEWS

VOLUME = {
    'shop': VIEWS['counter'][0],
    'intersection': VIEWS['passing'][0],
    'verdi': (-55.4, 102.4, 18.6, -60, 91.1, 20.8),
    'gallery': (-178, -149, 22.5, -166, -128, 26),
    'roof': (-161, -148, 43, -170, -126, 28),
}


def capture(folder, profile, motion=False, coast=False, portraits=False, skins=None, civilian=None, corner=False, client=None):
    folder.mkdir(parents=True, exist_ok=True)
    width, height = (1280, 720) if motion else (1920, 1080)
    with serve(WEB/'public') as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=[
            '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--enable-features=Vulkan', '--use-vulkan=swiftshader'])
        page = browser.new_page(viewport=dict(width=width, height=height))
        page.set_default_timeout(720000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)
        page.on('console', lambda m: errors.append(m.text[:512]) if m.type == 'error' or
                any(s in m.text for s in ['GPUValidationError', 'Invalid CommandBuffer', 'WebGPU uncaptured error']) else None)
        if client:
            page.route('**/babylon/civilian-game.js*', lambda route: route.fulfill(
                path=client, content_type='text/javascript'))
        if skins:
            # Isolate the original actor meshes in the same environment.
            for key in ['runner', 'commuter', 'resident']:
                path = skins / (key + '.glb.gz')
                page.route('**/models/buceo/' + path.name, lambda r, request, path=path: r.fulfill(path=path))
        page.goto(url + 'play.html?test=1&renderer=webgpu&quality=ultra&vehicle=gt&weather=clear&hour=16&fps=30&rivera=' + profile + ('&civilian=0' if civilian == 'before' or skins else ''), wait_until='commit')
        page.wait_for_function('window.ready || window.failed')
        if errors or page.evaluate('!!window.failed'):
            raise RuntimeError(errors)
        page.locator('#start').click()
        page.add_style_tag(content='body>*:not(#world){display:none!important}')

        def snap(name, pose, state):
            page.screenshot(path=folder/(name + '.jpg'), quality=94)
            if errors or not state['webgpu'] or (state['width'], state['height']) != (width, height):
                raise RuntimeError((errors, state))
            (folder/(name + '.json')).write_text(json.dumps(dict(camera=pose, state=state), indent=2))
            print(name, state['network'], flush=True)

        if corner:
            corner_views = {
                **VIEWS,
                'understory': ((-93.8, 188.8, 16.56, -80.6, 191.6, 18.28), 16, 'clear'),
                'grido': ((-109.34, 181.31, 16.86, -113.63, 175.43, 16.54), 16, 'clear'),
            }
            state = page.evaluate('study.frame(-1, 1.8, 2)')
            snap('drive', state['chase'], state)
            for name in ['passing', 'understory', 'grido', 'counter', 'solanoSide']:
                pose = corner_views[name][0]
                snap(name, pose, page.evaluate('p=>study.view(p)', pose))
            browser.close()
            return

        page.keyboard.press('f')
        player = page.evaluate('study.observer()')
        if player['mode'] != 'walk':
            raise RuntimeError(player)
        if motion:
            page.keyboard.down('w')
            for i in range(18):
                if i == 8:
                    page.keyboard.down('Shift')
                state = page.evaluate('study.keyframe(.09)')
                snap(f'f{i:03}', page.evaluate('study.observer()'), state)
        else:
            state = page.evaluate('study.keyframe(.05)')
            if civilian:
                if civilian == 'after' and not state.get('civilian', {}).get('visible'):
                    raise RuntimeError(state.get('civilian'))
                if civilian == 'after':
                    if not state.get('resident', {}).get('visible'):
                        raise RuntimeError(state.get('resident'))
                    for hint in ['Primer plano', 'Siguiente vista', 'Primer plano', 'Siguiente vista', 'Ver peatón']:
                        page.keyboard.press('j')
                        if hint not in page.locator('#hint').text_content():
                            raise RuntimeError(page.locator('#hint').text_content())
                cast = {e['name']: e['pose'] for e in page.evaluate('study.portraits()')}
                pose = cast['commuter']
                x, y, z, a, b, h = pose
                scale = (z - h) / .26
                floor = h - 1.35 * scale
                dx, dy = (x - a) / 1.24, (y - b) / 1.24
                u, v = cast['resident'][3:5]
                mid_x, mid_y = (a + u)/2, (b + v)/2
                for name, camera in [
                    ('resident', cast['resident']),
                    ('pair', [mid_x - 7*dy, mid_y + 7*dx, floor + 3.5, mid_x, mid_y, floor + 1.1]),
                    ('commuter', pose),
                    ('street', [a + 2.2*dx - 1.05*dy, b + 2.2*dy + 1.05*dx, floor + 1.3,
                                a, b, floor + .88*scale]),
                    ('profile', [a + .65*dx + 1.2*dy, b + .65*dy - 1.2*dx, floor + 1.58*scale,
                                 a, b, floor + 1.31*scale]),
                ]:
                    print(name, camera, state.get('civilian'), errors[:2], flush=True)
                    snap(name, camera, page.evaluate('p=>study.view(p)', camera))
                browser.close()
                return
            if not coast and not skins:
                snap('walk', page.evaluate('study.observer()'), state)
            extras = page.evaluate('study.portraits()') if portraits or skins else []
            print('NPC cameras',extras,flush=True)
            x, y, z, a = (player[k] for k in ('x', 'y', 'z', 'heading'))
            portrait = (x+1.38*math.cos(a), y+1.38*math.sin(a), z+1.58, x, y, z+1.34)
            for name, pose in [('portrait', portrait), *((e['name'],e['pose']) for e in extras), *VOLUME.items()]:
                if skins and name not in ('portrait','resident','commuter'):
                    continue
                if coast and name not in ('gallery', 'roof'):
                    continue
                snap(name, pose, page.evaluate('p=>study.view(p)', pose))
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('profile', choices=['film', 'volume', 'showcase'])
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--corner', action='store_true', help='Replay the same six Rivera views')
    mode.add_argument('--motion', action='store_true')
    mode.add_argument('--coast', action='store_true')
    mode.add_argument('--portraits', action='store_true')
    mode.add_argument('--skins', type=Path, help='Compare previous rig files from this folder in the current district')
    mode.add_argument('--civilian', choices=['before', 'after'], help='Match the commuter in both Volume builds')
    parser.add_argument('--client', type=Path, help='Use a compiled baseline civilian-game.js for the corner')
    args = parser.parse_args()
    if args.client and (not args.corner or args.profile != 'showcase' or not args.client.is_file()):
        parser.error('A baseline client requires showcase --corner and a local bundle')
    if args.civilian and args.profile != 'volume':
        parser.error('Civilian review requires Volume')
    capture(args.folder, args.profile, args.motion, args.coast, args.portraits, args.skins, args.civilian, args.corner, args.client)
