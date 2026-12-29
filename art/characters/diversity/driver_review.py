"""Run from a clean output directory: python driver_review.py base|pr /path/to/web/public."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import os
import sys
import threading

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def record(label, root):
    """Keep a frame journal, so a long software render can restart on the same fixed tick."""
    handler = partial(Quiet, directory=root)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'), args=[
            '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader',
            '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width': 960, 'height': 1080})
        page.set_default_timeout(600000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script('let seed=71; Math.random=()=> (seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296')
        page.goto(f'http://127.0.0.1:{server.server_port}/play.html?test=1&vehicle=taxi', wait_until='commit')
        page.wait_for_function('window.ready||window.failed')
        page.locator('#start').click()
        page.add_style_tag(content='body>*:not(#world){display:none!important}')
        page.evaluate('()=>{for(let i=0;i<60;i++)study.tick(1/60)}')
        journal = Path(label + '.json')
        rows = json.loads(journal.read_text()) if journal.exists() else []
        actions = [
            ([1.16, 1.18, -.433, .235, 1.105, -.382],
             {1: ['w', 'q'], 10: ['a'], 21: ['-a', 'd'], 36: ['-d', '-w', 'Space']}),
            ([.14, 1.132, .346, .32, 1.052, -.39],
             {0: ['-Space'], 2: ['w'], 26: ['-w', 'Space']}),
        ]
        for take, (coords, events) in enumerate(actions):
            for i in range(48):
                for key in events.get(i, []):
                    if key == 'q':
                        page.keyboard.press(key)
                    elif key.startswith('-'):
                        page.keyboard.up(key[1:])
                    else:
                        page.keyboard.down(key)
                page.evaluate('()=>{for(let j=0;j<4;j++)study.tick(1/60)}')
                index = take * 48 + i
                if index < len(rows):
                    continue
                obs = page.evaluate("""async coords=>{
                  const p=study.observer(),c=Math.cos(p.heading),s=Math.sin(p.heading);
                  const pt=(x,y,z)=>[p.x+x*c+z*s,p.y+x*s-z*c,p.z+y];
                  const [x,y,z,X,Y,Z]=coords;
                  const stats=await study.view([...pt(x,y,z),...pt(X,Y,Z)]);
                  return {...p,gpu:stats.webgpu,work:study.work()};
                }""", coords)
                print(index, *[obs[k] for k in ('speed','wheelAngle','collided','flashing')], errors, flush=True)
                assert not errors and obs['gpu'] and obs['mode'] == 'drive'
                page.screenshot(path=f'{label}{index:03d}.png')
                rows.append(obs)
                journal.write_text(json.dumps(rows))
        browser.close()
        server.shutdown()


def compare(dest):
    import subprocess
    from math import degrees
    from statistics import median
    from PIL import Image, ImageDraw, ImageFont

    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=True)
    runs = {label: json.loads(Path(label + '.json').read_text()) for label in ('base', 'pr')}
    assert all(len(rows) == 96 for rows in runs.values())
    for left, right in zip(*runs.values()):
        for key in ('x', 'y', 'z', 'heading', 'wheelAngle', 'speed', 'collided', 'braking'):
            assert abs(left[key] - right[key]) < 1e-6, (key, left[key], right[key])

    def metrics(rows):
        result = {}
        for key in ('calls', 'activeIndices', 'residentBytes'):
            values = sorted(r['work'][key] for r in rows)
            result[key] = dict(median=median(values), p95=values[int(0.95 * len(rows))])
        return result

    stats = {key: dict(all=metrics(rows), steering=metrics(rows[:48]), braking=metrics(rows[48:]),
                       calls=[r['work']['calls'] for r in rows])
             for key, rows in runs.items()}
    (dest / 'play.json').write_text(json.dumps(stats, indent=2) + '\n')
    font = ImageFont.truetype('DejaVuSans-Bold.ttf', 31)
    small = ImageFont.truetype('DejaVuSans.ttf', 26)
    digits = ImageFont.truetype('DejaVuSansMono.ttf', 27)
    navy, mint, grey = '#0a202c', '#82eed3', '#dce4eb'
    versions = [('base', 'ANTES   /   #531', grey), ('pr', 'AHORA   /   V1', mint)]

    def panel(start, i, replay):
        idx = start + i
        row = runs['pr'][idx]
        frame = Image.new('RGB', (1920, 1080), navy)
        for x, (key, text, ink) in zip((0, 960), versions):
            with Image.open(f'{key}{idx:03d}.png') as shot:
                assert shot.size == (960, 1080)
                frame.paste(shot, (x, 0))
            d = ImageDraw.Draw(frame, 'RGBA')
            d.rectangle((x, 0, x + 960, 76), fill=(9, 25, 35, 232))
            d.text((x+32, 37), text, font=font, fill=ink, anchor='lm')
            title = 'C-ELYSÉE    /    PLAY' if not x else ('DETALLE   0,5×' if replay else 'TIEMPO REAL   1×')
            d.text((x+928, 37), title, font=small, fill='white', anchor='rm')
        d.rectangle((958, 0, 961, 1080), fill=navy)
        d.rectangle((0, 993, 1920, 1080), fill=(9, 25, 35, 244))
        if start:
            action = 'Aceleración' if i < 26 else ('Frenada' if row['speed'] > .05 else 'Recuperación')
        else:
            action = ('Señalero izquierdo' if i < 10 else 'Giro a la izquierda' if i < 21 else
                      'Contragiro' if i < 36 else 'Vuelta al centro')
        d.text((33, 1032), action, font=font, fill=mint, anchor='lm')
        speed = abs(row['speed']) * 3.6
        angle = degrees(row['wheelAngle'])
        d.text((1885, 1032), f'{speed:4.1f} km/h     Ruedas {angle:+05.1f}°     {4*(i+1)/60:4.2f} s',
               font=digits, fill='white', anchor='rm')
        d.rectangle((0, 1072, (i+1)*40, 1080), fill=mint)
        return frame

    for name, start, still in [('volante', 0, 19), ('frenada', 48, 31)]:
        cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
               '-s', '1920x1080', '-r', '15', '-i', '-', '-an', '-c:v', 'libx264',
               '-threads', '3', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
               str(dest / (name + '.mp4'))]
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
            for replay in (False, True):
                for i in range(48):
                    frame = panel(start, i, replay)
                    if not replay and i == still:
                        frame.save(dest / (name + '.jpg'), quality=95)
                    data = frame.tobytes()
                    encoder.stdin.write(data)
                    if replay:
                        encoder.stdin.write(data)
            encoder.stdin.close()
        if encoder.returncode:
            raise RuntimeError('Video encode failed')


if __name__ == '__main__':
    if sys.argv[1] == 'compare':
        compare(sys.argv[2])
    else:
        record(*sys.argv[1:])
