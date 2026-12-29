"""Record the standard Play route on two builds, then combine the paired frames.

From a scratch directory, run this script with each of these argument lists:
    before /absolute/path/to/base/web/public
    after /absolute/path/to/v2/web/public
    rear /absolute/path/to/v2/web/public
    compare /absolute/path/to/destination
"""
import json
import os
import subprocess
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from statistics import median

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

FPS = 15
COUNT = 135
EVENTS = {
    8: {'a'}, 25: {'w'}, 41: {'s'}, 54: set(), 65: {'a'},
    74: {'a', 'Shift'}, 86: {'a', 'Shift', 'Space'},
    89: {'a', 'Shift'}, 102: {'a'}, 110: set(),
}
CAPTIONS = {
    0: 'Reposo', 8: 'Arranque lateral', 25: 'Giro de 90°', 41: 'Media vuelta',
    54: 'Frenada', 59: 'Reposo', 65: 'Caminata', 74: 'Aceleración', 86: 'Salto',
    98: 'Aterrizaje', 102: 'Desaceleración', 110: 'Frenada', 115: 'Reposo',
}


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def record(name, root):
    handler = partial(Quiet, directory=root)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'), args=[
            '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader',
            '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width': 720, 'height': 540})
        page.set_default_timeout(260000)
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.add_init_script('let seed=71; Math.random=()=> (seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296')
        url = f'http://127.0.0.1:{server.server_port}/play.html?test=1&hour=12&weather=clear'
        page.goto(url, wait_until='commit')
        page.wait_for_function('window.ready||window.failed')
        page.locator('#start').click()
        page.keyboard.press('f')
        page.evaluate('()=>{for(let i=0;i<60;i++)study.tick(1/60)}')
        page.add_style_tag(content='body>*:not(#world){display:none!important}')
        samples, held = [], set()
        for i in range(COUNT):
            if i in EVENTS:
                for key in held - EVENTS[i]:
                    page.keyboard.up(key)
                for key in EVENTS[i] - held:
                    page.keyboard.down(key)
                held = EVENTS[i]
            state = page.evaluate("""async rear=>{
                if (rear) {
                    for(let i=0;i<4;i++)study.tick(1/60);
                    const view=study.observer(), {x,y,z,yaw}=view;
                    const stats=await study.view([x+3.35*Math.sin(yaw),y-3.35*Math.cos(yaw),
                        z+1.81,x,y,z+0.95]);
                    return {view,gpu:stats.webgpu,work:study.work()};
                }
                for(let i=0;i<3;i++)study.tick(1/60);
                const stats=await study.keyframe(1/60);
                return {view:study.observer(),gpu:stats.webgpu,work:study.work()};
            }""", name == "rear")
            if errors or not state['gpu'] or state['view']['mode'] != 'walk':
                raise RuntimeError((errors, state))
            samples.append(state)
            page.screenshot(path=f'{name}{i:03d}.jpg', quality=95)
        Path(name + '.json').write_text(json.dumps(samples))
        browser.close()
        server.shutdown()


def compare(dest):
    dest.mkdir(parents=True, exist_ok=True)
    versions = ('before', 'after')
    data = [json.loads(Path(name + '.json').read_text()) for name in versions]
    if not all(len(run) == COUNT for run in data):
        raise ValueError('Incomplete capture')
    for i, pair in enumerate(zip(*data)):
        if pair[0]['view'] != pair[1]['view'] or not all(s['gpu'] for s in pair):
            raise ValueError(f'Different player state or backend at frame {i}')
    stats = {}
    for name, run in zip(versions, data):
        stats[name] = {}
        for field in ('calls', 'activeIndices', 'residentBytes'):
            values = sorted(s['work'][field] for s in run)
            stats[name][field] = {'median': median(values), 'p95': values[int(0.95 * COUNT)]}
    (dest / 'play.json').write_text(json.dumps(stats, indent=2) + '\n')
    big = ImageFont.truetype('DejaVuSans-Bold.ttf', 24)
    small = ImageFont.truetype('DejaVuSans.ttf', 19)
    color = '#7fe9cf'
    rear = json.loads(Path('rear.json').read_text())
    if len(rear) != COUNT or any(a['view'] != b['view'] for a, b in zip(data[1], rear)):
        raise ValueError('Rear angle out of sync')
    for title, filename, start, stop in [('Giros y apoyos', 'giros', 0, 65),
                                         ('Carrera y salto', 'salto', 65, COUNT),
                                         ('Movimiento v2', 'angulos', 0, COUNT)]:
        panels = [(0, 'before', 'ANTES    /    #513 con mochila', '#c0d2e1'),
                  (562, 'after', 'DESPUÉS    /    v2 sin mochila', color)]
        if filename == 'angulos':
            panels = [(0, 'after', '01    /    Vista lateral del salto', '#c0d2e1'),
                      (562, 'rear', '02    /    Vista trasera del salto', color)]
        cmd = ['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
               '-s', '1120x640', '-r', str(FPS), '-i', '-', '-an', '-c:v', 'libx264',
               '-threads', '2', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
               str(dest / (filename + '.mp4'))]
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
            replay = (38, 60) if filename == 'giros' else (83, 107)
            timeline = [(i, 1) for i in range(start, stop)] + [(i, 2) for i in range(*replay)]
            if filename == 'angulos':
                timeline = timeline[:COUNT]
            for i, copies in timeline:
                frame = Image.new('RGB', (1120, 640), '#10232e')
                draw = ImageDraw.Draw(frame)
                heading = title if copies == 1 else 'Detalle    /    Repetición a 0,5×'
                draw.text((18, 12), heading, fill='white', font=big)
                caption = CAPTIONS[max(t for t in CAPTIONS if t <= i)]
                speed = data[0][i]['view']['speed']
                draw.text((1100, 16), f'{caption}    /    {speed:.2f} m/s', font=small, fill=color, anchor='rt')
                for x, name, label, ink in panels:
                    draw.text((x + 18, 56), label, fill=ink, font=small)
                    with Image.open(f'{name}{i:03d}.jpg') as image:
                        if copies == 1:
                            shot = image.crop((81, 0, 639, 540))
                        else:
                            shot = image.crop((174, 110, 546, 470)).resize((558, 540), Image.Resampling.LANCZOS)
                        frame.paste(shot, (x, 88))
                draw.rectangle((0, 633, 1119, 639), fill='#375261')
                first, last = (start, stop) if copies == 1 else replay
                draw.rectangle((0, 633, int(1119 * (i + 1 - first) / (last - first)), 639), fill=color)
                if copies == 2 and i in (45, 99):
                    frame.save(dest / (filename + '.jpg'), quality=94)
                encoder.stdin.write(frame.tobytes() * copies)
            encoder.stdin.close()
        if encoder.returncode:
            raise RuntimeError('Video encode failed')


if __name__ == '__main__':
    action, folder = sys.argv[1:]
    if action == 'compare':
        compare(Path(folder))
    elif action in ('before', 'after', 'rear'):
        record(action, folder)
    else:
        raise SystemExit(__doc__)
