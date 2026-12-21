"""Open the shipped game with software WebGPU. Check behavior, not frame rate."""
import argparse
import json
import os
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
from visual import serve
from controls import controls
from migration import STREETSCAPE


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
    # A single startup frame misses effects reused across different sector
    # materials. Visit the coast, switch to shelters, then return inland.
    props = json.loads((TOOLS.parent / 'public/assets/props.json').read_text())
    for key in ('rambla', 'stop', 'metal', 'verdi'):
        state = page.evaluate('pose => study.view(pose)', STREETSCAPE[key][1])
        network, layers = state['network'], state['facades']
        assert state['webgpu'] and network['loaded'] and not network['errors'] and not network['pending'], state
        assert layers['cornerElements'] == 228 and layers['mappedPanels'] > 0, layers
        for field, source in [('busStops', 'stops'), ('containers', 'containers'), ('medians', 'medians')]:
            assert layers[field] == len(props[source]), layers
        page.screenshot(path=out / (key+'.jpg'), quality=92)
        assert not errors, errors
    print('Verified Buceo streetscape across sector and material changes', layers, flush=True)
    assert not errors, errors
    page.close()


def resume(browser, root, out):
    """Exercise the production launcher, clock, audio tick and storage without test hooks."""
    page = browser.new_page(viewport={'width': 1280, 'height': 720})
    page.set_default_timeout(360000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(root, wait_until='commit')
    page.wait_for_url('**/play.html')
    page.wait_for_selector('#start:enabled')
    assert page.evaluate('typeof window.study') == 'undefined'
    assert page.locator('#start').inner_text() == 'Jugar'
    page.locator('#start').click()
    page.wait_for_function('document.querySelector("#speed small").textContent.includes("FPS")')
    page.keyboard.press('c')
    page.keyboard.press('Escape')
    page.wait_for_selector('#options[open]')
    page.select_option('#cap', '60')
    snapshot = 'JSON.parse(localStorage.getItem("montevideo.babylon.game.v1"))'
    saved = page.evaluate(snapshot)
    assert saved and saved['mode'] == 'drone' and saved['drone']['z'] > 0, saved
    assert page.evaluate('localStorage.getItem("montevideo-drive:game:v1")') is None
    page.reload(wait_until='commit')
    page.wait_for_selector('#start:enabled')
    assert page.evaluate(snapshot) == saved
    assert page.locator('#start').inner_text() == 'Continuar'
    assert page.input_value('#cap') == '60'
    page.screenshot(path=out/'continue.jpg')
    page.locator('#start').click()
    assert page.locator('#speed strong').inner_text() == 'Dron'
    page.keyboard.press('c')
    page.keyboard.press('Escape')
    assert page.evaluate(snapshot)['mode'] == 'car'
    # The game measures regular RAF frames without invoking the lab runner.
    page.locator('#recordPerformance').click()
    page.wait_for_function("document.querySelector('#download').hasAttribute('href')")
    page.keyboard.press('Escape')
    with page.expect_download() as event:
        page.locator('#download').click()
    report = json.loads(event.value.path().read_text())
    assert report['initial']['webgpu'] and report['elapsedMs'] >= 10000, report
    assert report['frameMs']['count'] > 0 and report['drawCalls']['max'] > 0, report
    assert report['simulationAndSubmitMs']['count'] == report['frameMs']['count'] + 1, report
    assert 'session' not in report['initial']['graphics']
    print('Verified live diagnostic download', flush=True)
    assert not errors, errors
    print('Verified root launch, live clock, saved drone and return to car', flush=True)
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
            resume(browser, url, args.out)
        browser.close()
