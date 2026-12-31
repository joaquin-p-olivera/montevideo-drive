"""Open the shipped game with software WebGPU. Check behavior, not frame rate."""
import argparse
import json
import os
from pathlib import Path
import sys

from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
from visual import serve
from controls import controls, resume_controls
from migration import STREETSCAPE


def check_city(path):
    """The DOM map and FPS counter still work over an empty canvas."""
    with Image.open(path) as image:
        w, h = image.size
        center = image.crop((w // 4, h // 4, 3 * w // 4, 2 * h // 3))
        assert max(ImageStat.Stat(center).stddev[:3]) > 5, f'Empty 3D view in {path}'


def redirects(browser, root):
    for missing, legacy in ((True, False), (False, False), (True, True), (False, True)):
        bundle = 'game.js' if legacy else 'civilian-game.js'
        query = '?quality=ultra' + ('&civilian=0' if legacy else '')
        page = browser.new_page()
        page.add_init_script("Object.defineProperty(navigator, 'gpu', {value: " +
                             ("undefined" if missing else "{}") + "})")
        page.route(f'**/babylon/{bundle}*', lambda route: route.fulfill(
            content_type='text/javascript', body="""export function startGame(webgl) {
            if (!webgl) throw Error('Adapter unavailable');
            window.startedGL = true;
        }"""))
        page.goto(root + query, wait_until='commit')
        page.wait_for_function('window.startedGL === true')
        assert 'play.html' in page.url and 'quality=ultra' in page.url and 'renderer=webgl' in page.url
        page.close()


def fallback(browser, root, out):
    page = browser.new_page(viewport={'width': 1920, 'height': 1080})
    page.set_default_timeout(600000)
    errors = []
    page.add_init_script("Object.defineProperty(navigator, 'gpu', {value: undefined})")
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text[:400]) if m.type == 'error' else None)
    page.on('response', lambda r: errors.append(r.url) if not r.ok or '/app.js' in r.url else None)
    page.goto(root+'play.html?test=1&weather=wet', wait_until='commit')
    page.wait_for_function('window.ready || window.failed')
    assert page.evaluate('window.ready === true'), errors
    page.locator('#start').click()
    for key in ('rambla', 'verdi'):
        state = page.evaluate('pose => study.view(pose)', STREETSCAPE[key][1])
        assert not state['webgpu'] and state['facades']['mappedPanels'] > 0, state
        assert state['network']['loaded'] and not state['network']['errors'], state
        page.screenshot(path=out/f'webgl-{key}.jpg')
        check_city(out/f'webgl-{key}.jpg')
    assert not errors, errors
    print('Verified Babylon WebGL 2 without navigator.gpu', flush=True)
    page.close()


def play(browser, root, out):
    page = browser.new_page(viewport={'width': 1280, 'height': 720})
    page.set_default_timeout(900000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text[:400]) if m.type == 'error' else None)
    page.on('response', lambda r: errors.append(r.url) if not r.ok else None)
    page.goto(root+'play.html?test=1', wait_until='commit')
    page.wait_for_function('window.ready || window.failed')
    assert page.evaluate('window.ready===true'), errors
    stats = page.evaluate('study.stats()')
    assert stats['webgpu'] and stats['motionAA'] and stats['compactIndexBytesSaved'] > 0, stats
    print('Ready', stats['residentBytes'], stats['compactIndexBytesSaved'], flush=True)
    page.screenshot(path=out/'welcome.jpg')
    page.locator('#start').click()
    assert page.locator('#measure').count() == 0
    page.screenshot(path=out/'driving.jpg')
    check_city(out/'driving.jpg')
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
    resume_controls(page)
    controls(page, out)
    # A single startup frame misses effects reused across different sector
    # materials. Visit the coast, switch to shelters, then return inland.
    props = json.loads((TOOLS.parent / 'public/assets/props.json').read_text())
    # Play consolidates the two Solano López / Rambla records into one sidewalk site.
    rambla = {(63.22, -19.67), (61.37, -17.11)}
    sites = {(x, y) for x, y, *_ in props['containers']}
    expected_containers = len(props['containers']) - int(rambla <= sites)
    for key in ('rambla', 'stop', 'metal', 'verdi'):
        state = page.evaluate('pose => study.view(pose)', STREETSCAPE[key][1])
        network, layers = state['network'], state['facades']
        assert state['webgpu'] and network['loaded'] and not network['errors'] and not network['pending'], state
        assert layers['cornerElements'] == 228 and layers['mappedPanels'] > 0, layers
        assert layers['containers'] == expected_containers, (layers['containers'], expected_containers)
        for field, source in [('busStops', 'stops'), ('medians', 'medians')]:
            assert layers[field] == len(props[source]), layers
        page.screenshot(path=out / (key+'.jpg'), quality=92)
        assert not errors, errors
    print('Verified Buceo streetscape across sector and material changes', layers, flush=True)
    # Prove the real engine, timing and counter paths work on a short run.
    # Never gate on software renderer throughput.
    review = page.evaluate('() => study.driveReview(4)')
    assert review['frameMs']['count'] == (4 if review['initial']['cap'] == 60 else 2), review
    assert review['sampledPeak']['residentSectorBytes'] > 0 and review['final']['webgpu'], review
    assert review['drawCalls']['max'] > 0, review
    (out / 'route-smoke.json').write_text(json.dumps(review, indent=2))
    assert not errors, errors
    page.close()


def resume(browser, root, out):
    """Exercise the production launcher, clock, audio tick and storage without test hooks."""
    # SwiftShader can miss the production first-view deadline while warming
    # WebGPU twice. Keep both launches small, then exercise the normal resize
    # path before the desktop screenshots and live performance recording.
    page = browser.new_page(viewport={'width': 640, 'height': 360})
    page.set_default_timeout(360000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: print(m.text[:500], flush=True) if m.type == 'warning' else None)
    page.goto(root, wait_until='commit')
    page.wait_for_url('**/play.html')
    page.wait_for_selector('#start:enabled')
    assert page.locator('#backend').text_content() == 'WebGPU', page.url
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
    assert page.locator('#backend').text_content() == 'WebGPU', page.url
    page.set_viewport_size({'width': 1280, 'height': 720})
    page.wait_for_function("""() => {
        const canvas = document.querySelector('#world');
        return canvas.width === 1280 && canvas.height === 720;
    }""")
    assert page.evaluate(snapshot) == saved
    assert page.locator('#start').inner_text() == 'Continuar'
    assert page.input_value('#cap') == '60'
    page.screenshot(path=out/'continue.jpg')
    page.locator('#start').click()
    assert page.locator('#speed strong').inner_text() == 'Dron'
    page.screenshot(path=out/'resumed.jpg')
    check_city(out/'resumed.jpg')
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
    assert (report['initial']['width'], report['initial']['height']) == (1280, 720), report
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
            fallback(browser, url, args.out)
        browser.close()
