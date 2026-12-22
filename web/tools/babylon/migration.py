"""Matched, fixed world-space camera samples. Never infer FPS from the films."""
import argparse
import json
from pathlib import Path
import sys
import os

from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WEB/'tools'))
from visual import serve

# East, north, elevation in municipal local metres. Both cameras have 60° vertical FOV.
STILLS = {
    'rivera': (-103,192,16.6,-95,182,17.6),
    'more': (-98,191,16.8,-122,201,23),
    'solano': (-67,157,17.6,-54,167,19.8),
    'verdi': (-47,136,17.7,-55,150,18.2),
    'playa': (129,-118,3.6,154,-119,2.4),
    'rambla': (75,-53,18,132,-103,2),
}
# Residential reference poses in absolute municipal elevations. Keep these
# outside STILLS so the legacy three-engine gallery remains reproducible.
RESIDENTIAL = {
    'verdi-east': (367, 346, 15.03, 377.8, 335.5, 18.43),
    'asturias': (149, 348, 11.14, 133, 319, 14.14),
    'asamblea': (-155.6, 283.4, 13.57, -170, 303, 14.17),
    'ramos': (-398, 242, 23.05, -420, 209, 24.35),
    'solano-south': (36.4, 17.5, 13.94, 49.3, 27, 16.14),
}
# Use a separate folder from the generic weather and motion review.
STREETSCAPE = {
    'rambla': ('Rambla · Edificio 1008', (312,66,11,339,96,24)),
    'stop': ('Rivera · Refugio de madera', (-81,211,15.65,-82,219,14.95)),
    'metal': ('Solano López · Refugio metálico', (-117,223,15.1,-125,223.5,14.7)),
    'more': ('More Buceo · Contenedor', (-113,191,16.65,-115,199,15.8)),
    'verdi': ('Verdi · Ceda el paso', (-53,104,17.98,-43,110,16.9)),
    'median': ('Rambla · Separador central', (92,-51,12,105,-34,7)),
    'speed': ('Velocidad máxima', (365,64,10.25,373,62,10.6)),
}
TRACKS = {
    'centro': ((-121,187,19,-91,196,18),(-95,201,19,-77,172,17)),
    'costa': ((62,-74,25,120,-118,1),(146,-112,7,193,-97,3)),
}


def cameras(moving, steps=18):
    if not moving:
        return STILLS
    return {f'{key}-{i:03}':[x+(y-x)*i/(steps-1) for x,y in zip(a,b)]
            for key,(a,b) in TRACKS.items() for i in range(steps)}


CONDITIONS = {'day': ('more', 'verdi', 'rambla'), 'night': ('rivera', 'verdi')}


def capture(browser, root, folder, engine, moving, lighting=False, streetscape=False, residential=False, options=False):
    w,h=(1280,720) if moving else (1920,1080)
    page=browser.new_page(viewport={'width':w,'height':h})
    page.set_default_timeout(480000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text[:400]) if m.type=='error' else None)
    page.on('response',lambda r:errors.append([r.url,r.status]) if not r.ok else None)
    page.on('requestfailed',lambda r:errors.append(r.url))
    babylon=engine=='babylon'
    url='play.html?test=1&weather=wet&hour=12' if babylon else '?test=1&quality=ultra&weather=wet&hour=12&traffic=60&people=100'
    if babylon:
        page.on('console',lambda m:errors.append(m.text[:400]) if 'WebGPU startup failed' in m.text else None)
    page.goto(root+url,wait_until='commit')
    page.wait_for_function('window.ready||window.failed||window.appReady' if babylon else 'window.appReady')
    if page.evaluate('window.failed') or errors:
        raise RuntimeError(errors)
    startup = page.evaluate("performance.now()")
    if babylon:
        if not page.evaluate('window.ready===true'):
            raise RuntimeError('Desktop renderer fell back to WebGL')
        page.add_style_tag(content='body>*:not(#world){display:none!important}')
    else:
        page.add_style_tag(content='body>*:not(#app), #app>*:not(canvas){display:none!important}')
    folder.mkdir(exist_ok=True,parents=True)
    samples = {key:pose for key,(_,pose) in STREETSCAPE.items()} if streetscape else dict(cameras(moving))
    if lighting:
        if moving:
            raise ValueError('Use fixed views to compare lighting')
        for period, names in CONDITIONS.items():
            for key in names:
                samples[period+'-'+key] = STILLS[key]
    if residential:
        samples.update({'day-'+k: v for k, v in RESIDENTIAL.items()})
    last = 'wet'
    for name,pose in samples.items():
        path=folder/(name+'.jpg')
        if path.exists() and path.with_suffix('.json').exists():
            continue
        period = name.split('-')[0] if '-' in name and not moving else 'wet'
        if period != last:
            hour = 16 if period == 'day' else 22
            if babylon:
                page.evaluate("""hour => {
                    const weather = document.querySelector('#weather');
                    if (weather.value !== 'clear') {
                        weather.value = 'clear';
                        weather.dispatchEvent(new Event('change'));
                    }
                    const slider = document.querySelector('#hour');
                    slider.value = hour * 60;
                    slider.dispatchEvent(new Event('input'));
                }""", hour)
            else:
                page.evaluate("hour => { app.weather('clear'); app.hour(hour); }", hour)
            last = period
        if babylon:
            state=page.evaluate('a=>study.view(a)',pose)
        else:
            state=page.evaluate('a=>{app.view(...a);return app.timings()}',pose)
        if babylon:
            network=state.get('network',{})
            if not state['webgpu'] or network.get('errors') or not network.get('loaded'):
                raise RuntimeError(state)
        if (state['width'],state['height'])!=(w,h):
            raise RuntimeError(state)
        if errors:
            raise RuntimeError(errors)
        page.screenshot(path=path,quality=95)
        with Image.open(path) as im:
            if im.size!=(w,h) or ImageStat.Stat(im.convert('L')).stddev[0]<10:
                raise RuntimeError(path)
        heap = page.evaluate('performance.memory?.usedJSHeapSize ?? null')
        path.with_suffix('.json').write_text(json.dumps(dict(
            camera=pose, state=state, readyMs=startup, jsHeapBytes=heap)))
        print(engine,name,state.get('width'),state.get('height'),flush=True)
    if options:
        # Change the real menu controls in the same running session.
        page.evaluate("""() => {
            const select = document.querySelector('#weather');
            select.value = 'cloudy';
            select.dispatchEvent(new Event('change'));
        }""")
        for variant in ('cloudy', 'cloudy-msaa'):
            if variant.endswith('msaa'):
                page.evaluate("""() => {
                    const controls = Array.from(document.querySelectorAll('#effects button'));
                    for (const caption of ['FXAA', 'MSAA 4×'])
                        controls.find(el => el.textContent === caption).click();
                }""")
            state = page.evaluate('a => study.view(a)', STILLS['more'])
            if state['planar'] or state['prePassSamples'] != (4 if variant.endswith('msaa') else 1):
                raise RuntimeError((variant, state))
            page.screenshot(path=folder/(variant+'.jpg'), quality=95)
            (folder/(variant+'.json')).write_text(json.dumps(dict(camera=STILLS['more'], state=state)))
            if errors:
                raise RuntimeError(errors)
        page.evaluate('''() => {
            const controls = Array.from(document.querySelectorAll('#effects button'));
            for (const caption of ['FXAA', 'MSAA 4×'])
                controls.find(el => el.textContent === caption).click();
            const select = document.querySelector('#weather');
            select.value = 'rain';
            select.dispatchEvent(new Event('change'));
        }''')
        state = page.evaluate('a => study.view(a)', STILLS['rivera'])
        if errors or not state['webgpu'] or state['prePassSamples'] != 1:
            raise RuntimeError((errors, state))
        page.screenshot(path=folder/'rain.jpg', quality=95)
        (folder/'rain.json').write_text(json.dumps(dict(camera=STILLS['rivera'], state=state)))
    page.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('output',type=Path)
    parser.add_argument('engine',choices=['three','babylon'])
    mode=parser.add_mutually_exclusive_group()
    mode.add_argument('--streetscape',action='store_true')
    mode.add_argument('--motion',action='store_true')
    mode.add_argument('--lighting',action='store_true')
    parser.add_argument('--residential', action='store_true')
    parser.add_argument('--options', action='store_true')
    args=parser.parse_args()
    if args.options and (not args.lighting or args.engine != 'babylon'):
        parser.error('--options requires babylon --lighting')
    if args.residential and not args.lighting:
        parser.error('--residential requires --lighting')
    with serve(WEB/'public') as root,sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=[
            '--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader',
            '--enable-features=Vulkan','--use-vulkan=swiftshader'])
        capture(browser,root,args.output/args.engine,args.engine,args.motion,args.lighting,args.streetscape,args.residential,args.options)
        browser.close()
