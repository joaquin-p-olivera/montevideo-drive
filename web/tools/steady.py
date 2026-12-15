"""Compare stationary Ultra frames and rendering work from a drone in Buceo."""
import argparse
import base64
import json
import os
from pathlib import Path

from PIL import Image, ImageChops, ImageStat
from visual import serve, sync_playwright


def check_lighting(shot, report):
    # Solano south of Verdi. Keep the sky and lit pavement outside the
    # railing sample. At 864 px the individual bars span just 1–2 pixels.
    for weather in ('wet', 'clear'):
        frame = shot('baranda_'+weather,
                     f"app.weather('{weather}',19);app.eye(18,50,3.8,4,62,3.95)")
        rail = frame.crop((0,67,155,130))
        report['glints_'+weather] = sum(rail.histogram()[141:])
        report['sill_glints_'+weather] = sum(frame.crop((0,245,161,290)).histogram()[141:])
        report['rail_mean_'+weather] = ImageStat.Stat(rail).mean[0]

    crossing = shot('rivera_noche', "app.weather('clear',23.75);app.eye(-89,191,2,-85,210,2.3)")
    north = shot('solano_noche', 'app.eye(-140,261,1.8,-128,244,1.9)')
    # An invalid HDR sample on an upper balcony used to black out the
    # entire view through bloom, including street lights and the arcade.
    assert north.getextrema()[1] > 100, 'Black frame facing south from Devoto'
    # Unlit asphalt between the lamp pools, then the shaded Diamantis arcade.
    report['road_mean'] = ImageStat.Stat(crossing.crop((63,275,356,342))).mean[0]
    report['arcade_mean'] = ImageStat.Stat(north.crop((185,172,390,235))).mean[0]
    report['wall_glints'] = sum(north.crop((644,197,700,214)).histogram()[121:])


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
        page.set_viewport_size({'width':864, 'height':422})
        page.wait_for_function("document.querySelector('#app canvas').width === 864")
        check_lighting(shot, report)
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

    for weather in ('wet', 'clear'):
        assert report['glints_'+weather] < 12, f'Bright metal speckles in {weather}'
        assert report['sill_glints_'+weather] < 12, f'Window sill speckles in {weather}'
        assert 30 < report['rail_mean_'+weather] < 90
    assert 22 < report['road_mean'] < 55, 'Check street light spread at Rivera'
    assert 6 < report['arcade_mean'] < 25, 'Check indirect light at Diamantis'
    assert report['wall_glints'] < 8, 'Check spurious lit windows on blank wall'
