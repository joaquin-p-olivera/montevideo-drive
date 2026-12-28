"""Exercise the production WebGPU benchmark and compare fixed driver poses."""
import argparse
from controls import controls
import json
import os
import re
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
from visual import serve

LOADS = [(1920, 1080, 30, 50), (1920, 1080, 60, 100), (1920, 1080, 100, 200),
         (2560, 1440, 150, 300), (3840, 2160, 60, 100)]


def observe_requests(page, root, errors):
    # Chromium reports AbortController cancellations as request failures.
    # Only the sector queue may discard these, up to its actual abort count.
    sector = re.compile(re.escape(root) + r'babylon/sectors/-?\d+_-?\d+-[0-9a-f]{16}\.bin')
    aborted = []

    def failed(request):
        if request.failure == 'net::ERR_ABORTED' and sector.fullmatch(request.url):
            aborted.append(request.url)
        else:
            errors.append(f'{request.failure} {request.url[:180]}')

    def verify(network):
        if network['errors'] or len(aborted) > network['cancelled']:
            raise RuntimeError((network, aborted, errors))

    page.on('requestfailed', failed)
    page.on('response', lambda r: errors.append(r.url[:180]) if not r.ok else None)
    return verify


def exercise(page, root, out):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text[:500]) if m.type == "error" else None)
    verify_network = observe_requests(page, root, errors)
    page.set_default_timeout(1500000)
    page.goto(root + 'babylon.html?renderer=integral&test', wait_until='commit')
    page.wait_for_function('window.ready||window.failed')
    if page.evaluate('window.failed') or errors:
        raise RuntimeError(errors)
    start = page.evaluate('study.stats()')
    if not (start['residentTiles'] < start['tiles'] and start['heroTriangles'] > 1000):
        raise RuntimeError(start)
    page.screenshot(path=out / 'start.jpg', quality=95)
    page.keyboard.press('h')
    page.screenshot(path=out / 'controls.jpg', quality=95)
    # Compile the coastal materials on a real WebGPU pass. The benchmark
    # route stays inland and can miss shader errors in streamed meshes.
    from migration import STILLS
    page.keyboard.press('h')
    coast = page.evaluate('pose=>study.view(pose)', STILLS['rambla'])
    page.screenshot(path=out / 'rambla.jpg', quality=95)
    if coast['network']['errors'] or not coast['network']['released'] or errors:
        raise RuntimeError(errors or coast)
    page.keyboard.press('h')
    page.evaluate('study.frame(-1,0,1)')
    controls(page, out)
    page.on('console', lambda m: print(m.text, flush=True) if m.text.startswith("level ") else None)
    page.evaluate("""new MutationObserver(() => {
        const s=document.querySelector('#progress').textContent
        if(s.includes('Preparando')) console.log('level '+s)
    }).observe(document.querySelector('#progress'),{childList:true})""")
    page.click('#stress')
    page.wait_for_function("document.querySelector('#report').open || !document.body.classList.contains('testing')")
    if not page.locator('#report').is_visible():
        raise RuntimeError(errors or page.locator('#progress').text_content())
    with page.expect_download() as download:
        page.locator('#report button').first.click()
    path = out / 'software.json'
    download.value.save_as(path)
    data = json.loads(path.read_text())
    actual = [(r['width'], r['height'], r['cars'], r['people']) for r in data]
    if actual != LOADS or any(not r['webgpu'] or not r['frames'] for r in data):
        raise RuntimeError((actual, errors))
    page.locator('#report button').last.click()
    page.wait_for_function('study.stats().width===1280&&study.stats().height===720')
    for name in ['ao', 'ssr', 'ao', 'ssr', 'night', 'storm']:
        page.evaluate('s=>study.option(s)', name)
    page.keyboard.press('h')
    page.screenshot(path=out / 'night.jpg', quality=95)
    for t in (0, 520 / 60):
        state = page.evaluate('t=>study.frame(-1,t,1)', t)
    page.screenshot(path=out / 'verdi.jpg', quality=95)
    verify_network(state['network'])
    if state['player']['distance'] < 115 or state['evictedTiles'] == 0 or errors:
        raise RuntimeError(errors or state)
    print('Verified five extents, JSON, night, SSR, AO, Verdi and buffer eviction')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('out', type=Path)
    args = parser.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    with serve(TOOLS.parent / 'public') as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=[
            '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--enable-features=Vulkan', '--use-vulkan=swiftshader',
        ])
        page = browser.new_page(viewport={'width': 1280, 'height': 720})
        exercise(page, url, args.out)
        page.close()
        from play_spatial import compare_play
        compare_play(browser, url, args.out)
        browser.close()
