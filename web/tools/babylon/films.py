"""Encode native 720p comparisons from review.py and drive.py captures."""
import argparse
from contextlib import contextmanager
import json
import math
from pathlib import Path
import subprocess

from PIL import Image, ImageDraw, ImageFont

RATE = 24
INK, MINT, CLOUD = '#0b1722', '#88f2ce', '#f2f7fb'
FONT = ImageFont.truetype('DejaVuSans-Bold.ttf', 19)
SMALL = ImageFont.truetype('DejaVuSans.ttf', 17)


@contextmanager
def writer(path):
    cmd = ['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
           '-s', '1280x720', '-framerate', str(RATE), '-i', '-', '-an', '-c:v', 'libx264',
           '-pix_fmt', 'yuv420p', '-threads', '1', '-crf', '16', '-preset', 'veryfast',
           '-movflags', '+faststart', str(path)]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as pipe:
        def write(im, repeat=1):
            frame = im.tobytes()
            for _ in range(repeat):
                pipe.stdin.write(frame)
        yield write
    if pipe.returncode:
        raise RuntimeError('Video encoding failed')


def frame(path):
    with Image.open(path) as image:
        if image.size != (1280, 720):
            raise ValueError(path)
        return image.convert('RGB')


def label(im, text, x=24, y=20, right=False, font=FONT):
    draw = ImageDraw.Draw(im)
    w = round(draw.textlength(text, font=font)) + 28
    if right:
        x = 1280 - x - w
    draw.rounded_rectangle((x, y, x+w, y+42), radius=9, fill=INK)
    draw.text((x+14, y+20), text, anchor='lm', fill=MINT if right else CLOUD, font=font)


def corner(baseline, normal, output):
    with writer(output / 'Buceo-v2-v3-720p.mp4') as write:
        for i, name in enumerate(['Rivera y Solano López', 'Sedán y Grido', 'Comercios', 'Desde la vereda']):
            a = frame(baseline / f'v2-{i}-on.png')
            b = frame(normal / f'view-{i}.jpg')
            for k in range(RATE*6):
                progress = max(0, min(1, (k/RATE - 1.6)/2.8))
                x = round(640*(1+math.cos(math.pi*progress)))
                im = b.copy()
                if x:
                    im.paste(a.crop((0, 0, x, 720)), (0, 0))
                if 0 < x < 1280:
                    ImageDraw.Draw(im).line((x, 0, x, 720), fill=MINT, width=3)
                if x > 235:
                    label(im, 'Babylon v2')
                if x < 1045:
                    label(im, 'Babylon v3', right=True)
                label(im, f'0{i+1}    /    {name}    ·    WebGPU', y=656, font=SMALL)
                write(im)


def sequence(folder):
    rows = json.loads((folder / 'frames.json').read_text())
    return [(r, folder / (r['name']+'.jpg')) for r in rows if r['name'].startswith('drive-')]


def drive(normal, high, output):
    a, b = sequence(normal), sequence(high)
    if len(a) != 37 or len(b) != 19:
        raise ValueError('Expected 37 normal frames and 19 intensive frames')
    with writer(output / 'Buceo-conduccion-720p.mp4') as write:
        for items in [a, b]:
            for i, (r, path) in enumerate(items):
                im = frame(path)
                label(im, 'Babylon v3    /    Rivera → Solano López → Verdi')
                label(im, f"{r['cars']} autos   ·   {r['people']} peatones", right=True)
                label(im, 'Recorrido por fotogramas   ·   Mismo volante y acelerador', y=656, font=SMALL)
                label(im, f"{r['player']['distance']:.0f} m", y=656, right=True)
                write(im, RATE if i in (0, len(items)-1) else (8 if items is a else 16))
        for i in [0, 5, 10, 14, 18]:
            (ra, pa), (rb, pb) = a[2*i], b[i]
            if any(abs(ra['player'][k]-rb['player'][k]) > .01 for k in ('x','y','heading')):
                raise ValueError('Camera paths diverged')
            im = Image.new('RGB', (1280, 720), INK)
            for x, path in [(0, pa), (640, pb)]:
                im.paste(frame(path).resize((640, 360), Image.Resampling.LANCZOS), (x, 180))
            label(im, 'Normal    /    8 autos y 20 peatones', y=115)
            label(im, 'Intensa    /    14 autos y 40 peatones', y=115, right=True)
            label(im, 'Misma posición    ·    Población total del sector', y=562, font=SMALL)
            label(im, f"{ra['player']['distance']:.0f} m", right=True, y=562)
            write(im, 2*RATE)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for arg in ('baseline', 'normal', 'high', 'output'):
        parser.add_argument(arg, type=Path)
    parser.add_argument('--film', choices=['corner', 'drive', 'both'], default='both')
    options = parser.parse_args()
    options.output.mkdir(parents=True, exist_ok=True)
    if options.film != 'drive':
        corner(options.baseline, options.normal, options.output)
    if options.film != 'corner':
        drive(options.normal, options.high, options.output)
