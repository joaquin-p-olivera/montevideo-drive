"""After npm run build:runtime, run python tools/babylon/credits.py from web."""
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from visual import serve


def check_sources(page, panel):
    content = panel.locator('div')
    original = page.locator('#credits').text_content()
    assert content.text_content().startswith(original)
    assert 'Poly Haven (CC0)' in content.text_content()
    urls = '(links) => links.map(a => a.href)'
    expected = page.locator('#credits a').evaluate_all(urls)
    assert len(expected) == 5
    expected.extend(page.url.rsplit('/', 1)[0] + '/textures/' + path
                    for path in ('CREDITS.md', 'rivera/CREDITS.md'))
    assert panel.locator('a[target="_blank"][rel~="noopener"]').evaluate_all(urls) == expected
    assert panel.evaluate('el => el.scrollWidth <= el.clientWidth')


def check_play(browser, root):
    page = browser.new_page(viewport={'width': 390, 'height': 844}, has_touch=True)
    page.set_default_timeout(360000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(root + '?renderer=webgl', wait_until='commit')
    page.wait_for_url('**/play.html?renderer=webgl')
    intro = page.locator('#loading .sources')
    expect(page.locator('#credits')).to_be_hidden()
    intro.get_by_text('Créditos', exact=True).tap()
    check_sources(page, intro)
    intro.locator('summary').tap()
    page.locator('#start:enabled').tap()
    assert page.locator('#backend').text_content() == 'WebGL 2'
    expect(page.locator('.sources:visible')).to_have_count(0)
    page.locator('#menu').tap()
    dialog = page.get_by_role('dialog', name='Partida en pausa')
    panel = dialog.locator('.sources')
    toggle = panel.locator('summary')
    expect(toggle).to_be_in_viewport()
    toggle.tap()
    check_sources(page, panel)
    clock = page.locator('#clock').text_content()
    with page.expect_popup() as popup:
        panel.get_by_role('link', name='Torino', exact=False).tap()
    tab = popup.value
    tab.wait_for_load_state()
    assert tab.url == root + 'models/buceo/torino.md'
    assert 'FrankFkN' in tab.locator('body').inner_text()
    tab.close()
    expect(dialog).to_be_visible()
    assert page.locator('#clock').text_content() == clock
    toggle.tap()
    for width in (320, 900, 901, 1280):
        page.set_viewport_size({'width': width, 'height': 720})
        assert page.locator('#credits').is_visible() == (width > 900)
        assert dialog.evaluate('el => el.scrollWidth <= el.clientWidth')
        expect(toggle).to_be_in_viewport()
    page.keyboard.press('Escape')
    expect(dialog).to_be_hidden()
    expect(page.locator('#world')).to_be_focused()
    page.keyboard.press('Escape')
    expect(dialog).to_be_visible()
    expect(page.locator('#resume')).to_be_focused()
    page.keyboard.press('Tab')
    page.keyboard.press('Tab')
    expect(toggle).to_be_focused()
    page.keyboard.press('Enter')
    check_sources(page, panel)
    page.keyboard.press('Tab')
    expect(panel.locator('a').first).to_be_focused()
    page.keyboard.press('Shift+Tab')
    page.keyboard.press('Space')
    expect(panel.locator('div')).to_be_hidden()
    expect(dialog).to_be_visible()
    page.locator('#resume').click()
    expect(dialog).to_be_hidden()
    expect(page.locator('#world')).to_be_focused()
    assert not errors, errors
    print('Verified Play credits, mobile touch, keyboard, attribution links and resume')


if __name__ == '__main__':
    with serve(Path('public').resolve()) as url, sync_playwright() as pw:
        chromium = pw.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        check_play(chromium, url)
        chromium.close()
