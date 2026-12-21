"""Open the shipped game with software WebGPU. Check behavior, not frame rate."""
import argparse
import os
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
from visual import serve
from controls import controls


def redirects(browser, root):
    for missing in (True, False):
        page = browser.new_page()
        # Simulate a browser without WebGPU and a failed module download.
        page.add_init_script("Object.defineProperty(navigator, 'gpu', {value: " +
                             ("undefined" if missing else "{}") + "})")
        page.route('**/app.js*', lambda route: route.fulfill(
            content_type='text/javascript', body='window.legacy = true'))
        page.route('**/babylon/game.js*', lambda route: route.abort())
        page.goto(root, wait_until='commit')
        page.wait_for_function('window.legacy === true')
        assert ('renderer=three' in page.url) == (not missing), page.url
        page.close()


def play(browser, root, out):
    page = browser.new_page(viewport={'width': 1280, 'height': 720})
    page.set_default_timeout(900000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text[:400]) if m.type == 'error' else None)
    page.on('response', lambda r: errors.append(r.url) if not r.ok else None)
    page.goto(root+'play.html?test=1', wait_until='commit')
    page.wait_for_function('window.ready || window.appReady || window.failed')
    assert page.evaluate('window.ready===true'), errors
    stats = page.evaluate('study.stats()')
    assert stats['webgpu'] and stats['compactIndexBytesSaved'] > 0, stats
    print('Ready', stats['residentBytes'], stats['compactIndexBytesSaved'], flush=True)
    page.screenshot(path=out/'welcome.jpg')
    page.locator('#start').click()
    assert page.locator('#measure').count() == 0
    page.screenshot(path=out/'driving.jpg')
    page.keyboard.press('Escape')
    assert page.locator('#options').is_visible()
    page.select_option('#cap', '60')
    page.screenshot(path=out/'settings.jpg')
    page.locator('#resume').click()
    page.wait_for_function('!document.querySelector("#options").open')
    page.locator('#mute').click()
    assert page.locator('#mute').get_attribute('aria-label') == 'Activar sonido'
    page.locator('#mute').click()
    page.keyboard.press('h')
    assert page.locator('#top').is_visible()
    controls(page, out)
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('out', type=Path)
    parser.add_argument('--routing-only', action='store_true')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with serve(TOOLS.parent / 'public') as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=[
            '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--enable-features=Vulkan', '--use-vulkan=swiftshader',
        ])
        redirects(browser, url)
        if not args.routing_only:
            play(browser, url, args.out)
        browser.close()
