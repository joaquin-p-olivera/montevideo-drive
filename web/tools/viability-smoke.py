"""Check the built 720p UI under software rendering. Never use this clock for FPS."""
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright
from visual import serve


def run(browser, url, mode, *, webgpu=True):
    page = browser.new_page(permissions=['clipboard-read', 'clipboard-write'])
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(600_000)
    # Keep timestamps identical for callbacks sharing the same animation frame.
    page.add_init_script("""
      const raf = requestAnimationFrame.bind(window);
      let last, time = 0;
      window.requestAnimationFrame = cb => raf(now => {
        if (last !== now) { time += 7500; last = now; }
        cb(time);
      });
    """)
    if not webgpu:
        page.add_init_script("Object.defineProperty(navigator,'gpu',{value:undefined});")
    page.goto(url + 'viabilidad.html')
    page.select_option('#mode', mode)
    page.select_option('#order', 'webgpu')
    page.click('#start')
    page.wait_for_selector('#start:visible')
    assert not errors, errors
    assert not page.is_disabled('#copy'), page.inner_text('#status')
    page.click('#copy')
    report = json.loads(page.evaluate('navigator.clipboard.readText()'))
    assert report['resolution'] == [1280, 720] and not report['interrupted']
    assert ''.join(report['results']) == ('ABCDEF' if mode == 'all' else mode)
    for stage, pair in report['results'].items():
        assert list(pair) == ['webgpu', 'webgl']
        assert pair['webgl'].get('frames'), pair
        if webgpu:
            assert pair['webgpu'].get('frames'), pair
            assert pair['webgl']['scene'] == pair['webgpu']['scene'], pair
        else:
            assert pair['webgpu'].get('error')
        if stage == 'F':
            for result in pair.values():
                sectors = result['sectors']
                assert sectors['unloads'] > 0 and sectors['skipped'] == 0
                assert sectors['peakBytes'] <= sectors['byteLimit']
        print(stage, 'OK' if webgpu else 'WebGL fallback report OK')
    page.close()


if __name__ == '__main__':
    with serve(Path('public').resolve()) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--enable-unsafe-webgpu', '--use-angle=swiftshader',
                  '--enable-unsafe-swiftshader', '--enable-features=Vulkan',
                  '--use-vulkan=swiftshader'])
        run(browser, url, 'A', webgpu=False)
        run(browser, url, 'all')
        browser.close()
