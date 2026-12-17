"""Capture paired TSL output under Chromium SwiftShader (not a speed test)."""
import argparse
import base64
import os
from pathlib import Path
import sys

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from visual import serve


def compare(browser, url, output):
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def capture(message):
        if message.type == 'error' or 'validation error' in message.text.lower():
            errors.append(message.text)

    page.on('console', capture)
    page.set_default_timeout(240000)
    page.goto(url + 'rivera-gpu.html')
    page.wait_for_selector('#status[data-state]')
    assert not errors, errors[:3]
    assert page.locator('#status').get_attribute('data-state') == 'ready', page.inner_text('#status')
    images = []
    page.uncheck('#toggle')
    assert page.is_visible('#ao') and page.is_hidden('#result')
    page.check('#toggle')
    assert page.is_visible('#result') and page.is_hidden('#ao')
    for name in ['base', 'ao', 'result']:
        data = page.locator('#'+name).evaluate('canvas => canvas.toDataURL()')
        path = output / f'gpu-{name}.png'
        path.write_bytes(base64.b64decode(data.split(',')[1]))
        image = Image.open(path).convert('RGB')
        assert image.size == (1280, 720)
        assert ImageStat.Stat(image.convert('L')).stddev[0] > 10
        images.append(image)
    base, ao, result = images
    # Check the two effects independently. AO removes light. The diffuse
    # bounce must restore energy, even if the combined frame stays darker.
    for name, bright, dark, threshold in [
        ('occlusion', base, ao, 4), ('indirect', result, ao, 2),
    ]:
        hist = ImageChops.subtract(bright, dark).convert('L').histogram()
        changed = sum(hist[threshold:]) / sum(hist)
        print(f'{name} delta >= {threshold} levels: {changed:.2%}')
        assert changed > .001, name
        assert not sum(ImageChops.subtract(dark, bright).convert('L').histogram()[2:])
    hist = ImageChops.difference(base, result).convert('L').histogram()
    changed = sum(hist[4:]) / sum(hist)
    print(f'Combined delta >= 4 levels: {changed:.2%}')
    assert .02 < changed < .95, changed
    assert not errors, errors[:3]
    page.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with serve(Path(__file__).resolve().parents[2] / 'public') as url, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--enable-unsafe-webgpu', '--use-angle=swiftshader',
                  '--enable-unsafe-swiftshader', '--enable-features=Vulkan',
                  '--use-vulkan=swiftshader'])
        compare(browser, url, args.output)
        browser.close()
