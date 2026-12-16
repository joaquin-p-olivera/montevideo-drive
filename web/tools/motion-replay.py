"""Deterministic camera rail for comparing two local web builds with Playwright."""
import argparse
import base64
import json
import math
import os
from pathlib import Path
import subprocess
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
    edits = [
        ('window.app = {', 'window.app = {'+HOOK),
        ('probe(renderer,camera,scene.environment,TEST_MODE)', 'probe(renderer,camera,scene.environment,false)'),
        ('TEST_MODE || jump ? 10 : dt', 'jump ? 10 : dt'),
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
    kind, hour, weather, start, end, target = SHOTS[key]
    dx, dy = end[0]-start[0], end[1]-start[1]
    path = out/key
    path.mkdir(parents=True, exist_ok=True)
    stats = []
    for i in range(args.frames):
        f = i/(args.frames-1)
        pose = [a+(b-a)*f for a,b in zip(start,end)]
        pose.extend(target or [math.atan2(dy, dx)])
        values = [kind,pose,1/args.fps,i==0,hour,weather,f*math.hypot(dx,dy)]
        t = time.monotonic()
        data, info = page.evaluate("""a=>{
          const s=app.replay(...a),canvas=document.querySelector('#app canvas');
          return [canvas.toDataURL(),s];
        }""", values)
        if errors:
            raise RuntimeError(errors[0][:1800])
        file = path/f'{i:04}.png'
        file.write_bytes(base64.b64decode(data.split(',')[1]))
        with Image.open(file) as im:
            assert im.size == (args.width, args.width*9//16)
            assert ImageStat.Stat(im.convert('L')).stddev[0] > 5
        stats.append(dict(pose=pose, camera=info[:2], render=info[2]))
        print(key, i, round(time.monotonic()-t,2), info[2]['calls'], info[2]['triangles'], flush=True)
    (path/'frames.json').write_text(json.dumps(dict(fps=args.fps, hour=hour,weather=weather,
         width=args.width, flags=args.flags, frames=stats),indent=2)+'\n')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('root', type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--bundle',action='store_true')
    parser.add_argument('--shots',nargs='+',choices=SHOTS,default=list(SHOTS))
    parser.add_argument('--frames',type=int,default=32)
    parser.add_argument('--fps',type=int,default=10)
    parser.add_argument('--width',type=int,default=640)
    parser.add_argument('--flags',default='')
    args = parser.parse_args()
    if args.bundle:
        bundle(args.root)
    errors = []
    with serve(args.root.resolve()) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        page = browser.new_page(screen=dict(width=1920,height=1080),
            viewport=dict(width=args.width,height=args.width*9//16))
        page.add_init_script("""let seed=42;
            Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);""")
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
        page.on('response',lambda r:errors.append(r.url) if r.status>=400 else None)
        page.set_default_timeout(420000)
        page.goto(url+'?test=1&quality=ultra&season=summer&hour=12&traffic=0&people=0&vehicle=suv'+args.flags,wait_until='commit')
        page.wait_for_function('window.appReady===true')
        page.wait_for_load_state('networkidle')
        for key in args.shots:
            capture(page,args.out,args,key,errors)
        browser.close()


if __name__=='__main__':
    main()
