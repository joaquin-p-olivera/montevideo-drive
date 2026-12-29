"""Run against two built web/public directories from an empty scratch directory."""
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from statistics import median
import subprocess
import sys
import threading

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

FPS = 12
PAIR = 7 * FPS
LENGTH = 30 * FPS
# Events are expressed in quarter seconds.
events = {
    1: 'a', 6: 'w', 11: 's', 16: '', 18: 'd Shift', 23: '', 26: 'a Shift', 34: '',
    37: 'w', 44: 'w Shift', 49: 'w Shift Space', 50: 'w Shift', 55: 'w', 60: '',
    64: 's Shift', 74: '', 77: 'a', 83: '', 86: 'd Shift', 93: '', 96: 'w Shift',
    102: 'a Shift', 107: 's Shift', 113: 's', 117: '',
}


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def record(name, root):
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
        page.keyboard.press('f')
        page.evaluate('()=>{for(let i=0;i<60;i++)study.tick(1/60)}')
        held = set()
        journal = Path(name + '.json')
        rows = json.loads(journal.read_text()) if journal.exists() else []
        for i in range(PAIR if name == 'before' else LENGTH):
            if i % 3 == 0 and i // 3 in events:
                keys = set(events[i // 3].split())
                for k in sorted(held - keys):
                    page.keyboard.up(k)
                for k in sorted(keys - held):
                    page.keyboard.down(k)
                held = keys
            if i < len(rows):
                page.evaluate('()=>{for(let j=0;j<5;j++)study.tick(1/60)}')
                continue
            jpeg, view, work, width, height = page.evaluate("""async ()=>{
                for(let j=0;j<4;j++)study.tick(1/60);
                await study.keyframe(1/60);
                const c=document.querySelector('#world');
                return [c.toDataURL('image/jpeg',.96).split(',')[1],study.observer(),study.work(),c.width,c.height];
            }""")
            if errors or view['mode'] != 'walk' or (width, height) != (1920, 1080):
                raise RuntimeError((errors, view, width, height))
            Path(f'{name}{i:03d}.jpg').write_bytes(base64.b64decode(jpeg))
            rows.append(dict(view=view, work=work))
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


def compare(dest, full):
    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=True)
    before, after = [json.loads(Path(name + '.json').read_text()) for name in ('before', 'after')]
    assert len(before) == PAIR and len(after) >= PAIR
    fields = ('x', 'y', 'z', 'speed', 'heading', 'yaw')
    errors = {k: max(abs(a['view'][k] - b['view'][k]) for a, b in zip(before, after)) for k in fields}
    assert max(errors.values()) < 1e-6, errors

    font = ImageFont.truetype('DejaVuSans-Bold.ttf', 31)
    small = ImageFont.truetype('DejaVuSans.ttf', 26)
    digits = ImageFont.truetype('DejaVuSansMono.ttf', 28)
    navy, mint, grey = '#0a202c', '#82eed3', '#dce4eb'
    versions = [('before', 'ANTES   /   #537', grey), ('after', 'AHORA   /   V3', mint)]
    actions = {0: 'Reposo', 3: 'Primer paso', 8: 'Caminata', 18: 'Giro de 90°', 25: 'Caminata',
               33: 'Media vuelta', 41: 'Caminata', 48: 'Frenada', 54: 'Arranque en carrera',
               62: 'Contacto con el GT', 69: 'Recuperación', 78: 'Cambio de dirección'}

    def panel(start, end, idx, replay):
        frame = Image.new('RGB', (1920, 1080), navy)
        d = ImageDraw.Draw(frame, 'RGBA')
        for x, (key, text, ink) in zip((0, 960), versions):
            with Image.open(f'{key}{idx:03d}.jpg') as shot:
                assert shot.size == (1920, 1080)
                frame.paste(shot.crop((480, 0, 1440, 1080)), (x, 0))
            d.rectangle((x, 0, x + 960, 76), fill=(9, 25, 35, 232))
            d.text((x+32, 37), text, font=font, fill=ink, anchor='lm')
            title = 'RIVERA    /    PLAY' if not x else ('REPETICIÓN   0,5×' if replay else 'RECORRIDO   1×')
            d.text((x+928, 37), title, font=small, fill='white', anchor='rm')
        d.rectangle((958, 0, 961, 1080), fill=navy)
        d.rectangle((0, 993, 1920, 1080), fill=(9, 25, 35, 244))
        action = actions[max(i for i in actions if i <= idx)]
        d.text((33, 1032), action, font=font, fill=mint, anchor='lm')
        speed = after[idx]['view']['speed']
        label = f'{speed:.2f} m/s      {(idx+1)/FPS:05.2f} s'.replace('.', ',')
        d.text((1885, 1032), label, font=digits, fill='white', anchor='rm')
        d.rectangle((0, 1072, 1920 * (idx + 1 - start) / (end - start), 1080), fill=mint)
        return frame

    codec = ['-an', '-c:v', 'libx264', '-threads', '3', '-crf', '22',
             '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
    ffmpeg = ['ffmpeg', '-v', 'error', '-y']
    for name, start, end, still in [('giros', 0, 48, 35), ('frenada', 48, PAIR, 63)]:
        cmd = ffmpeg + ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1920x1080',
                        '-r', str(FPS), '-i', '-'] + codec + [str(dest / (name + '.mp4'))]
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
            for replay in (False, True):
                for idx in range(start, end):
                    frame = panel(start, end, idx, replay)
                    if not replay and idx == still:
                        frame.save(dest / (name + '.jpg'), quality=95)
                    data = frame.tobytes()
                    encoder.stdin.write(data)
                    if replay:
                        encoder.stdin.write(data)
            encoder.stdin.close()
        if encoder.returncode:
            raise RuntimeError('Video encode failed')
    if full:
        assert len(after) == LENGTH
        subprocess.run(ffmpeg + ['-framerate', str(FPS), '-i', 'after%03d.jpg', '-frames:v', str(LENGTH)]
                       + codec + [str(dest / 'rivera-30s.mp4')], check=True)
        stats = dict(maxDelta=errors, before=metrics(before), after=metrics(after[:PAIR]), full=metrics(after))
        (dest / 'play.json').write_text(json.dumps(stats, indent=2) + '\n')


if __name__ == '__main__':
    mode, path = sys.argv[1:]
    if mode in ('compare', 'pairs'):
        compare(path, mode == 'compare')
    elif mode in ('before', 'after'):
        record(mode, path)
    else:
        sys.exit('Use before|after WEB_PUBLIC or pairs|compare DEST')
