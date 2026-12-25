"""Package all evidence into one offline HTML file and exercise both versions."""
from base64 import b64encode
import json
import os
from pathlib import Path
import sys

from migration import WEB, serve, sync_playwright
from volume_review import VOLUME

KEYS = ['walk', 'portrait', *VOLUME]
MOVIES = ['pose','before','after','split']


def encode(path, mime):
    return 'data:'+mime+';base64,'+b64encode(path.read_bytes()).decode('ascii')


def build(folder, study="volume", keys=KEYS):
    template = (WEB.parent/'docs/buceo/rivera-trial'/study/'index.html').read_text()
    (folder/'index.html').write_text(template)
    frames = {side: {key: encode(folder/side/(key+'.jpg'), 'image/jpeg') for key in keys}
              for side in ('before','after')}
    movies = {key: encode(folder/(key+'.mp4'), 'video/mp4') for key in MOVIES}
    packed = template.replace("const asset = (side, key) => side + '/' + key + '.jpg';",
                              'const frames = '+json.dumps(frames)+';\nconst asset = (s,k) => frames[s][k];')
    packed = packed.replace("const movie = key => key + '.mp4';",
                            'const movies = '+json.dumps(movies)+';\nconst movie = k => movies[k];')
    if 'const movies =' not in packed or 'const frames =' not in packed:
        raise ValueError('Review template has changed')
    if study == 'streetlife':
        for side in ('front','back'):
            packed = packed.replace(f'href="{side}.jpg"', 'href="'+encode(folder/(side+'.jpg'),'image/jpeg')+'"')
    (folder/'comparar.html').write_text(packed)


def check(folder, keys=KEYS):
    with serve(folder.resolve()) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=['--disable-gpu'])
        for name in ('index.html','comparar.html'):
            page = browser.new_page(viewport={'width':1366,'height':768})
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(url+name)
            if 'commuter' in keys:
                for side in ('front','back'):
                    assert page.locator('#'+side).evaluate("""async a => {
                      const preview = new Image();
                      preview.src = a.href;
                      await preview.decode();
                      return preview.naturalHeight === 1080 && preview.naturalWidth === 1920;
                    }""")
            for key in keys:
                page.select_option('#controls select',key)
                assert page.evaluate('''async () => {
                  const images = [...document.images];
                  await Promise.all(images.map(img => img.decode()));
                  return images.length===2 && images[0].src!==images[1].src &&
                    images.every(img => img.naturalWidth===1920 && img.naturalHeight===1080);
                }''')
                page.click('#zoom')
                assert page.evaluate("document.images[0].width > document.querySelector('figure').clientWidth")
                page.click('#zoom')
            for value in ('0','100','50'):
                page.click('[data-cut="'+value+'"]')
                assert page.locator('input').input_value()==value
            page.click('#toggle')
            for key in MOVIES:
                page.select_option('#clip',key)
                page.wait_for_function('''() => {
                  const v=document.querySelector('video');
                  return v.readyState>0 && v.videoWidth===1280 && v.videoHeight===720;
                }''')
                assert page.locator('#download').get_attribute('download')=='Buceo-'+key+'.mp4'
            page.click('#toggle')
            assert page.locator('figure').is_visible()
            page.set_viewport_size({'width':390,'height':844})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            if errors:
                raise RuntimeError(errors)
            page.close()
            print(name,'verified')
        browser.close()


if __name__ == '__main__':
    folder = Path(sys.argv[1])
    study = 'streetlife' if '--street' in sys.argv[2:] else 'volume'
    keys = KEYS + (['commuter', 'resident'] if study=='streetlife' else [])
    build(folder, study, keys)
    check(folder, keys)
