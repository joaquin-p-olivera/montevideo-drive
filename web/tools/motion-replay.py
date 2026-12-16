"""Deterministic camera rail for comparing two local web builds with Playwright."""
import argparse
import base64
import json
import math
import os
from pathlib import Path
import subprocess
from statistics import median
import time

from PIL import Image, ImageStat
from visual import serve, sync_playwright

# Coordinates in local east/north metres. Each shot starts with fresh
# lighting history. Cut between streets instead of interpolating over lots.
SHOTS = {
    'coast': ('drone', 12, 'clear', [125,-94,44], [84,-44,25], [55,-7,3]),
    'north': ('car', 12, 'clear', [-39,125], [-64,158], None),
    'rivera': ('car', 18.75, 'clear', [-147,168.9], [-115,188.9], None),
    'more': ('eye', 12, 'clear', [-114.3,184.3,1.66], [-108,188.2,1.66], [-101.5,183.9,2.4]),
    'verdi': ('car', 16, 'wet', [-88,185.4], [-61.2,149.5], None),
}

# Compact 720p route. Short, slower movements keep close detail visible
# within a tolerable software-rendering budget.
SURFACE_SHOTS = {
    'north': ('car', 13, 'clear', [-44,131.6], [-53,143.48], None),
    'more': ('eye', 14, 'clear', [-60,144.8,1.66], [-57,147.2,1.66], [-54,150,3.5]),
    'rivera': ('eye', 18.25, 'clear', [-82,179,1.72], [-79,181.25,1.72], [-91,191,4]),
    'verdi': ('car', 16, 'wet', [-82,177.36], [-72.62,164.795], None),
    'coast': ('drone', 16, 'clear', [122,-117,2.4], [130,-119,2.4], [154,-123,1.6]),
}

# Inject only into the offline bundle. A test camera normally forces an
# immediate six-face probe at every pose, unlike a moving player.
HOOK = """
    replay(kind, pose, dt, first, hour, weather, distance) {
      if(first) {
        setWeather(weather,hour);
        selectMode(kind==='car'?'car':'drone');
        car.mesh.visible=kind==='car';
      }
      if(kind==='car'){
        car.place(...pose);
        car.wheelDistance=distance;
      } else {
        const [x,y,h,lx,ly,lh]=pose;
        drone.place(x,y,ground.heightAt(x,y)+h,lx,ly,ground.heightAt(lx,ly)+lh);
      }
      frame(dt);
      return [camera.position.toArray(),camera.quaternion.toArray(),renderer.info.render];
    },
"""


def bundle(root):
    src = Path("src/main.js").read_text()
    # S15 separates camera cuts from the 15 m culling refresh. Also
    # support paired captures against the earlier source tree.
    exposure_reset = 'cut' if 'TEST_MODE || cut ? 10 : dt' in src else 'jump'
    edits = [
        ('window.app = {', 'window.app = {'+HOOK),
        ('probe(renderer,camera,scene.environment,TEST_MODE', 'probe(renderer,camera,scene.environment,false'),
        (f'TEST_MODE || {exposure_reset} ? 10 : dt', f'{exposure_reset} ? 10 : dt'),
        ('jump || TEST_MODE);', 'jump);'),
    ]
    for old, new in edits:
        assert src.count(old) == 1, old
        src = src.replace(old, new)
    assert root.resolve() != Path('public').resolve(), 'use an isolated copy of public'
    subprocess.run(['../node_modules/.bin/esbuild', '--bundle','--minify','--format=iife',
                    '--define:import.meta.url=location.href','--target=es2020',
                    '--outfile='+str(root.resolve()/'app.js')], input=src, text=True,
                   cwd='src', check=True)


def capture(page, out, args, key, errors):
    route = SURFACE_SHOTS if args.surface else SHOTS
    kind, hour, weather, start, end, target = route[key]
    dx, dy = end[0]-start[0], end[1]-start[1]
    path = out/key
    path.mkdir(parents=True, exist_ok=True)
    manifest = path/'frames.json'
    # Never pair stale completed metadata with a partial re-recording.
    manifest.unlink(missing_ok=True)
    stats = []
    for i in range(args.frames):
        f = i/(args.frames-1)
        pose = [a+(b-a)*f for a,b in zip(start,end)]
        pose.extend(target or [math.atan2(dy, dx)])
        values = [kind,pose,1/args.fps,i==0,hour,weather,f*math.hypot(dx,dy)]
        t = time.monotonic()
        data, info, ms = page.evaluate("""a=>{
          const t=performance.now(), s=app.replay(...a), ms=performance.now()-t;
          const canvas=document.querySelector('#app canvas');
          return [canvas.toDataURL(),s,ms];
        }""", values)
        if errors:
            raise RuntimeError(errors[0][:1800])
        file = path/f'{i:04}.png'
        file.write_bytes(base64.b64decode(data.split(',')[1]))
        with Image.open(file) as im:
            assert im.size == (args.width, args.width*9//16)
            assert ImageStat.Stat(im.convert('L')).stddev[0] > 5
        stats.append(dict(pose=pose, camera=info[:2], render=info[2], submissionMs=ms))
        (path/'partial.json').write_text(json.dumps(stats))
        print(key, i, round(time.monotonic()-t,2), info[2]['calls'], info[2]['triangles'], flush=True)
    payload = dict(fps=args.fps, hour=hour,weather=weather,
         width=args.width, flags=args.flags, frames=stats, surface=args.surface)
    checkpoint=path/'partial.json'
    checkpoint.write_text(json.dumps(payload,indent=2)+'\n')
    checkpoint.replace(manifest)
    return stats


EFFECTS = ('sun', 'trees', 'shops', 'fleet', 'mirrors', 'probe', 'lod')


def profile(out, results):
    # Frame zero includes the lighting cut, six probe faces and compilation.
    # JS submission includes driver stalls. It is neither GPU time nor FPS.
    summary = {}
    for key, base in results['full'].items():
        cameras = [r['camera'] for r in base]
        summary[key] = {}
        for effect, shots in results.items():
            rows = shots[key]
            if cameras != [r['camera'] for r in rows]:
                raise ValueError(f'camera mismatch for {effect} in {key}')
            counters = {f:median(r['render'][f] for r in rows[1:]) for f in ('calls', 'triangles')}
            if min(counters.values()) <= 0:
                raise ValueError('empty render')
            counters['submissionMs'] = round(median(r['submissionMs'] for r in rows[1:]), 2)
            summary[key][effect] = counters
            print('motion-profile', key, effect, counters, flush=True)
    (out/'profile.json').write_text(json.dumps(summary, indent=2)+'\n')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('root', type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--bundle',action='store_true')
    parser.add_argument('--surface', action='store_true', help='five material comparisons at 1280x720')
    parser.add_argument('--shots',nargs='+',choices=SHOTS)
    parser.add_argument('--frames',type=int,default=32)
    parser.add_argument('--fps',type=int,default=10)
    parser.add_argument('--width',type=int,default=640)
    parser.add_argument('--flags',default='')
    parser.add_argument('--profile',action='store_true',help='capture full and seven exclusions with 12 traffic cars')
    parser.add_argument('--hardware',action='store_true',help='let Chrome choose its rendering backend')
    args = parser.parse_args()
    if args.surface:
        args.width, args.frames, args.fps = 1280, 14, 8
    if not args.shots:
        args.shots = list(SURFACE_SHOTS if args.surface else SHOTS)
    if args.frames < 2 or args.fps <= 0 or args.width <= 0:
        parser.error('use at least two frames, a positive fps and a positive width')
    if args.profile and args.flags:
        parser.error('profile controls its own flags')
    if args.bundle:
        bundle(args.root)
    errors = []
    with serve(args.root.resolve()) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
            args=[] if args.hardware else ['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        page = browser.new_page(screen=dict(width=1920,height=1080),
            viewport=dict(width=args.width,height=args.width*9//16))
        page.add_init_script("""let seed=42;
            Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);""")
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
        page.on('response',lambda r:errors.append(r.url) if r.status>=400 else None)
        page.set_default_timeout(420000)
        results = {}
        traffic = 12 if args.profile else 0
        query = f'?test=1&quality=ultra&season=summer&hour=12&traffic={traffic}&people=0&vehicle=suv'
        for effect in (('full', *EFFECTS) if args.profile else ('full',)):
            out = args.out/effect if args.profile else args.out
            if effect != 'full':
                args.flags = '&visualOff='+effect
            page.goto(url+query+args.flags,wait_until='commit')
            page.wait_for_function('window.appReady===true')
            page.wait_for_load_state('networkidle')
            results[effect] = {k:capture(page,out,args,k,errors) for k in args.shots}
        if args.profile:
            profile(args.out,results)
        browser.close()


if __name__=='__main__':
    main()
