"""Run from a clean output directory: python access_review.py base|pr /path/to/web/public."""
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
        page = browser.new_page(viewport={'width': 1920, 'height': 1080})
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
        for i in range(60 if label == "base" else 96):
            if i in (4, 52):
                page.keyboard.press('f')
            if i < len(rows):
                page.evaluate('()=>{for(let i=0;i<4;i++)study.tick(1/60)}')
                continue
            data = page.evaluate("""async ()=>{
              for(let i=0;i<3;i++)study.tick(1/60);
              const s=await study.keyframe(1/60);
              return {mode:study.observer().mode, gpu:s.webgpu, width:world.width,
                height:world.height, work:study.work()}
            }""")
            if errors or not data['gpu'] or [data['width'], data['height']] != [1920, 1080]:
                raise RuntimeError((errors, data))
            rows.append(data)
            page.screenshot(path=f'{label}{i:03d}.png')
            journal.write_text(json.dumps(rows))
            print(i, data['mode'], data['work']['calls'], flush=True)
        browser.close()
        server.shutdown()
        assert rows[47]['mode'] == 'walk' and rows[-1]['mode'] == 'drive'



def compare(dest):
    import subprocess
    from statistics import median
    from PIL import Image, ImageDraw, ImageFont

    dest = Path(dest)
    dest.mkdir(exist_ok=True, parents=True)
    runs = {label: json.loads(Path(label + '.json').read_text()) for label in ('base', 'pr')}
    for name, rows in runs.items():
        assert len(rows) == (60 if name == "base" else 96)
        for i, row in enumerate(rows):
            assert row['mode'] == ('walk' if 4 <= i < 52 else 'drive')
            assert row['gpu'] and row['width'] == 1920 and row['height'] == 1080

    def metrics(rows):
        result = {}
        for key in ['calls', 'activeIndices', 'residentBytes']:
            values = sorted(r['work'][key] for r in rows)
            result[key] = dict(median=median(values), p95=values[int(0.95 * len(rows))])
        return result

    stats = {key: dict(matched=metrics(rows[:60]), exit=metrics(rows[:48]), enter=metrics(rows[48:60]),
                       calls=[r['work']['calls'] for r in rows])
             for key, rows in runs.items()}
    (dest / 'play.json').write_text(json.dumps(stats, indent=2) + '\n')
    font = ImageFont.truetype('DejaVuSans-Bold.ttf', 32)
    small = ImageFont.truetype('DejaVuSans.ttf', 25)
    navy, mint, grey = '#0d202b', '#7de8ce', '#d3dfe6'

    def label(frame, left, width, text, ink, action, i, replay=False):
        d = ImageDraw.Draw(frame, 'RGBA')
        d.rectangle((left, 0, left + width, 82), fill=(9, 25, 35, 233))
        d.text((left + 32, 20), text, font=font, fill=ink)
        extra = 'Detalle a 0,5×' if replay else 'Play    /    C-Elysée'
        d.text((left + width - 32, 24), action + '    ·    ' + extra, anchor='rt', font=small, fill='white')
        d.rectangle((left, 1070, left + width, 1080), fill=navy)
        d.rectangle((left, 1070, left + (i+1)*width//48, 1080), fill=ink)
        if 4 <= i < 12:
            d.rounded_rectangle((left+32, 107, left+91, 165), radius=9, fill=mint)
            d.text((left+62, 134), 'F', font=font, fill=navy, anchor='mm')

    def panels(start, action):
        # The reference switch takes just 0.48s. Keep the final position
        # marked as a still when the new gesture lasts longer.
        count = 48 if start == 0 else 12
        versions = [('base', 'ANTES   /   #518', grey), ('pr', 'AHORA   /   V1', mint)]
        for key, text, ink in versions:
            for i in range(count if key == "base" else 48):
                with Image.open(f'{key}{start+i:03d}.png') as shot:
                    frame = shot.convert('RGB')
                label(frame, 0, 1920, text, ink, action, i)
                yield frame
                if key == 'base' and count < 48 and i == count-1:
                    label(frame, 0, 1920, 'ANTES   /   #518   ·   Pausa', ink, action, 47)
                    for _ in range(12):
                        yield frame
        for i in range(48):
            frame = Image.new('RGB', (1920, 1080), navy)
            for x, (key, text, ink) in zip((0, 960), versions):
                still = key == 'base' and i >= count
                if still:
                    text = 'ANTES   /   Pausa'
                idx = count - 1 if still else i
                with Image.open(f'{key}{start+idx:03d}.png') as shot:
                    frame.paste(shot.crop((480, 0, 1440, 1080)), (x, 0))
                label(frame, x, 960, text, ink, action, i, True)
            ImageDraw.Draw(frame).rectangle((958, 0, 961, 1079), fill=navy)
            yield frame
            yield frame

    for name, action, start in [('salida', 'Bajar', 0), ('entrada', 'Subir', 48)]:
        cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
               '-s', '1920x1080', '-r', '15', '-i', '-', '-an', '-c:v', 'libx264',
               '-threads', '3', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
               str(dest / (name + '.mp4'))]
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
            for frame in panels(start, action):
                encoder.stdin.write(frame.tobytes())
            encoder.stdin.close()
        if encoder.returncode:
            raise RuntimeError('Video encode failed')
        with Image.open('pr018.png' if start == 0 else 'pr071.png') as shot:
            shot.convert('RGB').save(dest / (name + '.jpg'), quality=95)


if __name__ == '__main__':
    if sys.argv[1] == 'compare':
        compare(sys.argv[2])
    else:
        record(*sys.argv[1:])
