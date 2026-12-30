"""Run against two built web/public directories from an empty scratch directory."""
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from math import hypot
from statistics import median
import subprocess
import sys
import threading

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

FPS = 12
LENGTH = FPS * 30
# Input times in 60 Hz simulation ticks. Clip intervals use the same clock.
events = {0: 'w Shift', 45: 'd Shift', 115: '', 145: 'a Shift', 205: '',
          360: 'd', 480: '', 570: 'a', 690: ''}
clips = {'alcance': (155, 320), 'cruce': (550, 740)}


group_keys = {
    0: 'w a', 115: 'w a Shift', 195: '', 240: 'w a', 350: '',
    440: 's d', 620: '', 675: 'w a Shift', 755: '', 790: 'w a',
    880: '', 930: 's d Shift', 1070: '', 1110: 'w a', 1240: '',
    1320: 's d', 1450: '', 1480: 'w a Shift', 1575: '', 1620: 'w a', 1750: '',
}


def approach_group(page):
    # Let the real sidewalk routes converge, then run around the rear of the GT.
    for _ in range(56):
        page.evaluate('()=>{for(let i=0;i<60;i++)study.tick(1/60)}')
    page.keyboard.down('Shift')
    page.keyboard.down('s')
    page.evaluate('()=>{for(let i=0;i<45;i++)study.tick(1/60)}')
    page.keyboard.up('s')
    page.keyboard.down('d')
    page.evaluate('()=>{for(let i=0;i<70;i++)study.tick(1/60)}')
    page.keyboard.up('d')
    page.keyboard.up('Shift')
    page.mouse.move(800, 550)
    page.mouse.down()
    page.mouse.move(996.35, 550)
    page.mouse.up()
    for _ in range(3):
        page.mouse.wheel(0, 140)
        page.evaluate('()=>{for(let i=0;i<5;i++)study.tick(1/60)}')
    page.evaluate('()=>{for(let i=0;i<20;i++)study.tick(1/60)}')
    page.evaluate('study.settle()')


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def record(name, root, *, intervals=clips, solo=events, group=group_keys):
    handler = partial(Quiet, directory=root)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'),
                                     args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width': 1920, 'height': 1080})
        page.set_default_timeout(300000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script('let seed=71; Math.random=()=> (seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296')
        page.goto(f'http://127.0.0.1:{server.server_port}/play.html?test=1&renderer=webgl', wait_until='commit')
        page.wait_for_function('window.ready||window.failed')
        page.locator('#start').click()
        if name == 'group':
            page.keyboard.press('Escape')
            page.select_option('#people', '300')
            page.click('#resume')
        page.keyboard.press('f')
        page.evaluate('()=>{for(let i=0;i<60;i++)study.tick(1/60)}')
        if name == 'group':
            approach_group(page)
        controls = group if name == 'group' else solo
        held = set()
        journal = Path(name + '.json')
        rows = json.loads(journal.read_text()) if journal.exists() else []
        done = {r['tick'] for r in rows}
        for i in range(0, LENGTH * 5, 5):
            if i == 115 and name != 'group':
                page.mouse.move(800, 550)
                page.mouse.down()
                page.mouse.move(1192.699, 550)
                page.mouse.up()
            if i in controls:
                keys = set(controls[i].split())
                for k in sorted(held - keys):
                    page.keyboard.up(k)
                for k in sorted(keys - held):
                    page.keyboard.down(k)
                held = keys
            if i in done or (name != 'group' and not any(a <= i < b for a, b in intervals.values())):
                if name != 'group' and i >= max(b for a, b in intervals.values()):
                    break
                page.evaluate('()=>{for(let j=0;j<5;j++)study.tick(1/60)}')
                continue
            jpeg, crowd, view, work, width, height = page.evaluate("""async ()=>{
                for(let j=0;j<4;j++)study.tick(1/60);
                await study.keyframe(1/60);
                const c=document.querySelector('#world');
                return [c.toDataURL('image/jpeg',.96).split(',')[1],study.reactions(),study.observer(),study.work(),c.width,c.height];
            }""")
            if errors or view['mode'] != 'walk' or (width, height) != (1920, 1080):
                raise RuntimeError((errors, view, width, height))
            Path(f'{name}{i//5:03d}.jpg').write_bytes(base64.b64decode(jpeg))
            rows.append(dict(tick=i, view=view, work=work, crowd=crowd))
            journal.write_text(json.dumps(rows))
            print(i, round(view['speed'], 2), work['calls'], flush=True)
        browser.close()
        server.shutdown()


def metrics(rows):
    result = {'frames': len(rows)}
    for key in ('calls', 'activeIndices', 'residentBytes'):
        values = sorted(r['work'][key] for r in rows)
        result[key] = dict(median=median(values), p95=values[int(0.95 * len(rows))])
    return result


def distance(row, person):
    return hypot(row['view']['x'] - person['x'], row['view']['y'] - person['y'])


def nearest(row):
    return min(distance(row, p) for p in row['crowd'] if p['id'] == 0)


def rows(name):
    return json.loads(Path(name + '.json').read_text())


def compare(dest, full):
    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=True)
    runs = {key: {r['tick']: r for r in rows(key)} for key in ['before', 'after']}
    assert runs['before'].keys() == runs['after'].keys()
    for key in ['x', 'y', 'speed', 'yaw']:
        assert abs(runs['before'][155]['view'][key] - runs['after'][155]['view'][key]) < 1e-5
    stats = {label: metrics(list(records.values())) for label, records in runs.items()}
    navy, mint, grey = '#09202b', '#82eed3', '#dee8ec'
    font = ImageFont.truetype('DejaVuSans-Bold.ttf', 31)
    small = ImageFont.truetype('DejaVuSans.ttf', 26)
    digits = ImageFont.truetype('DejaVuSansMono.ttf', 29)
    versions = [('before', 'ANTES   /   #551', grey), ('after', 'AHORA   /   V1', mint)]
    codec = ['-an', '-c:v', 'libx264', '-threads', '3', '-crf', '22',
             '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
    ffmpeg = ['ffmpeg', '-v', 'error', '-y']
    for clip, (a, b) in clips.items():
        ticks = range(a, b, 5)
        low = {}
        for key, records in runs.items():
            low[key] = min(ticks, key=lambda i: nearest(records[i]))
            stats[key][clip] = {'minDistanceM': round(nearest(records[low[key]]), 3),
                                'closestTick': low[key] + 5}
        label = 'Alcance en carrera' if clip == 'alcance' else 'Cruce caminando'
        cmd = ffmpeg + ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1920x1080',
                        '-r', str(FPS), '-i', '-'] + codec + [str(dest / (clip + '.mp4'))]
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
            for replay in (False, True):
                for i in ticks:
                    frame = Image.new('RGB', (1920, 1080), navy)
                    d = ImageDraw.Draw(frame, 'RGBA')
                    for x, (key, text, ink) in zip((0, 960), versions):
                        with Image.open(f'{key}{i//5:03d}.jpg') as shot:
                            assert shot.size == (1920, 1080)
                            frame.paste(shot.crop((480, 0, 1440, 1080)), (x, 0))
                        d.rectangle((x, 0, x+960, 76), fill=(9, 25, 35, 232))
                        d.text((x+32, 37), text, font=font, fill=ink, anchor='lm')
                        top = 'REPETICIÓN   0,5×' if replay else 'PLAY   /   RIVERA'
                        d.text((x+928, 37), top, font=small, fill='white', anchor='rm')
                        d.rectangle((x, 991, x+960, 1080), fill=(9, 25, 35, 240))
                        d.text((x+32, 1030), label, font=font, fill=ink, anchor='lm')
                        gap = f"Centros   {nearest(runs[key][i]):.2f} m".replace('.', ',')
                        d.text((x+928, 1030), gap, font=digits, fill='white', anchor='rm')
                    d.rectangle((958, 0, 961, 1080), fill=navy)
                    d.rectangle((0, 1072, 1920*(i-a+5)/(b-a), 1080), fill=mint)
                    if not replay and i == low['before']:
                        frame.save(dest / (clip + '.jpg'), quality=93)
                    data = frame.tobytes()
                    encoder.stdin.write(data)
                    if replay:
                        encoder.stdin.write(data)
            encoder.stdin.close()
        if encoder.returncode:
            raise RuntimeError('Video encode failed')
    if full:
        group = rows('group')
        assert [row['tick'] for row in group] == list(range(0, 1800, 5))
        contacts = [(r, p) for r in group for p in r['crowd'] if p.get('actor') == 'onFoot']
        stats['group'] = dict(metrics(group),
                              nearestM=round(min(distance(r, p) for r in group for p in r['crowd']), 3),
                              participants=sorted(set(p['id'] for r, p in contacts)),
                              responses=sorted(set(p['reason'] for r, p in contacts)))
        subprocess.run(ffmpeg + ['-framerate', str(FPS), '-i', 'group%03d.jpg', '-frames:v', str(LENGTH)]
                       + codec + [str(dest / 'rivera-30s.mp4')], check=True)
    (dest / 'play.json').write_text(json.dumps(stats, indent=2) + '\n')


if __name__ == '__main__':
    mode, path = sys.argv[1:]
    if mode in ('before', 'after', 'group'):
        record(mode, path)
    elif mode in ('pairs', 'compare'):
        compare(path, mode == 'compare')
    else:
        sys.exit('Use before|after|group WEB_PUBLIC or pairs|compare DEST')
