"""Compare stationary Ultra frames and rendering work from a drone in Buceo."""
import argparse
import base64
import json
import os
from pathlib import Path

from PIL import Image, ImageChops
from visual import serve, sync_playwright


def capture(out):
    out.mkdir(parents=True, exist_ok=True)
    errors, report = [], {}
    with serve(Path('public')) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                    args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width':640,'height':360})
        page.set_default_timeout(240000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.add_init_script("""let seed=42;
            Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);""")
        page.goto(url+'?test=1&quality=ultra&hour=12.75&traffic=0&people=0&taa=1', wait_until='commit')
        page.wait_for_function('window.appReady===true')
        page.wait_for_load_state('networkidle')

        def shot(name, statement):
            data, counters = page.evaluate("""()=>{""" + statement + """;
                return [document.querySelector('#app canvas').toDataURL(),app.info()]}""")
            path = out/(name+'.png')
            path.write_bytes(base64.b64decode(data.split(',')[1]))
            report[name] = counters
            print(name, counters)
            return Image.open(path).convert('L')

        shot('rambla', 'app.eye(154,13,23,117,4,5.2)')
        shot('solano', 'app.eye(-79,178,1.65,-90,191,2.8)')
        shot('cruce', 'app.eye(-80,179,1.65,-90,191,2.8)')
        for weather in ['clear', 'wet']:
            if weather == 'wet':
                shot('lluvia', "app.weather('wet',12.75);app.render()")
                assert page.evaluate('app.surface()[2] > 0')
            previous = None
            changed = []
            for i in range(5):
                frame = shot(f'{weather}-{i}', 'app.render()')
                # Static facades and poles, avoiding the sky and most moving foliage.
                region = frame.crop((20,85,340,240))
                assert region.getextrema()[1] - region.getextrema()[0] > 40
                if previous is not None:
                    hist = ImageChops.difference(region, previous).histogram()
                    changed.append(sum(hist[11:])/sum(hist))
                previous = region
            report[weather+'_changes'] = changed
            print(weather, changed)
        shot('giro', 'app.eye(-80,179,1.65,-93,189,3.4)')
        shot('retorno', 'app.eye(-80,179,1.65,-90,191,2.8)')
        browser.close()
    (out/'metrics.json').write_text(json.dumps(report,indent=2))
    if errors:
        raise RuntimeError(errors)
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    report = capture(parser.parse_args().output)
    # Real animation (wind, clouds) is expected. A shift of the entire
    # image affected over 19% of this crop on every baseline frame pair.
    for weather in ['clear', 'wet']:
        assert max(report[weather+'_changes']) < .025, f'Unstable {weather} view'
    assert report['retorno']['calls'] > 1
