"""Smoke test the real desktop loop, F3 session download and visibility handling."""
from pathlib import Path
import os
from urllib.parse import unquote

from visual import serve, sync_playwright


with serve(Path(__file__).resolve().parents[1] / 'public') as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport=dict(width=480, height=270), screen=dict(width=1440, height=900))
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.set_default_timeout(240000)
    page.goto(url + '?quality=low&fps=30&hour=12&session=15')
    page.wait_for_function('window.appReady && app.timings().cpu')
    assert page.locator('#fps-limit').input_value() == '30'
    assert page.locator('#diagnostics').is_visible()
    page.wait_for_timeout(1200)
    assert page.evaluate('app.timings().cpu.windowId') == 1
    page.evaluate('document.querySelector("#play").click()')
    page.wait_for_function('app.timings().cpu.windowId >= 2')
    page.evaluate("""() => {
        Object.defineProperty(document, 'hidden', {get: () => window.paused});
        window.paused = true;
        document.dispatchEvent(new Event('visibilitychange'));
    }""")
    paused = page.evaluate('app.timings().cpu.windowId')
    page.wait_for_timeout(1500)
    assert paused == page.evaluate('app.timings().cpu.windowId')
    page.evaluate("window.paused = false; document.dispatchEvent(new Event('visibilitychange'))")
    page.wait_for_function(f'app.timings().cpu.windowId > {paused}')
    page.wait_for_function("!!document.querySelector('#diagnostics a[href]')")
    csv = unquote(page.locator('#diagnostics a').get_attribute('href').split(',', 1)[1])
    assert csv.splitlines()[1].startswith('1,30,') and len(csv.splitlines()[1].split(',')) == 8
    page.locator('#fps-limit').select_option('45', force=True)
    assert 'fps=45' in page.url
    assert page.evaluate("localStorage.getItem('montevideo-drive:fps:v1')") == '45'
    assert page.locator('#diagnostics a').get_attribute('href') is None
    browser.close()
    assert not errors, errors
    print('Desktop Eco, Play, pause/resume, first active minute, CSV and limit change OK')
