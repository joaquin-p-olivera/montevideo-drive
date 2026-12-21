"""Produce two paired 720p films and a local, network-free 1080p gallery."""
from argparse import ArgumentParser
import json
from math import cos, pi
from pathlib import Path
from zipfile import ZipFile

from PIL import ImageDraw
from films import RATE, MINT, SMALL, label, writer
from integral_films import HD, FULL, picture
from migration import cameras

NAMES = dict(rivera='Rivera y Solano López', more='More Buceo', solano='Frentes de Solano López',
             verdi='Desde Verdi', rambla='Vista desde la Rambla', playa='Playa Buceo')
ROUTES = dict(centro=['rivera', 'more', 'solano', 'verdi'], costa=['rambla', 'playa'])
LABELS = ['Three.js · WebGL', 'Babylon · WebGPU']


def pair(root, key, size):
    images = []
    for engine in ('three', 'babylon'):
        source = root / engine / key
        row = json.loads(source.with_suffix('.json').read_text())
        state = row['state']
        if tuple(row['camera']) != tuple(cameras(size == HD)[key]):
            raise ValueError(f'Wrong pose for {source}')
        if (state['width'], state['height']) != size:
            raise ValueError(f'Wrong render extent for {source}')
        if engine == 'babylon' and (not state['webgpu'] or state['network']['errors']):
            raise ValueError(state)
        images.append(picture(source.with_suffix('.jpg'), size))
    return images


def gallery(root, output):
    rows = []
    template = Path(__file__).with_name('migration.html').read_text()
    with ZipFile(output / 'Buceo-migracion-1080p.zip', 'w') as bundle:
        for key, title in NAMES.items():
            pair(root, key, FULL)
            files = []
            for engine in ('three', 'babylon'):
                for ext in ('jpg', 'json'):
                    path = Path(engine) / (key+'.'+ext)
                    bundle.write(root / path, path)
                    if ext == 'jpg':
                        files.append(path.as_posix())
            rows.append([title, *files])
        bundle.writestr('index.html', template.replace('SCENES_HERE', json.dumps(rows)))


def wipe(write, a, b, title):
    for k in range(5*RATE):
        x = round(640 * (1 + cos(pi * min(1, max(0, (k/RATE - 1.3)/2.2)))))
        frame = b.copy()
        if x:
            frame.paste(a.crop((0, 0, x, 720)), (0, 0))
        if 0 < x < 1280:
            ImageDraw.Draw(frame).line((x, 0, x, 720), fill=MINT, width=3)
        if x > 250:
            label(frame, LABELS[0])
        if x < 1030:
            label(frame, LABELS[1], right=True)
        label(frame, title, y=654, font=SMALL)
        write(frame)


def film(root, output, route):
    points = [k for k in cameras(True) if k.startswith(route+'-')]
    path = output / f'Buceo-{route}-720p.mp4'
    with writer(path) as write:
        for key in ROUTES[route]:
            wipe(write, *pair(root, key, FULL), NAMES[key])
        frames = [pair(root, k, HD) for k in points]
        caption = 'Av. Rivera' if route == 'centro' else 'Rambla y playa'
        for side, name in enumerate(LABELS):
            for i, images in enumerate(frames):
                frame = images[side].copy()
                label(frame, name, right=bool(side))
                label(frame, f'{caption}   /   Capturas por pasos   ·   {i+1:02} de {len(points)}', y=654, font=SMALL)
                write(frame, RATE if i in (0, len(points)-1) else 6)
        for i, (a, b) in enumerate(frames):
            frame = a.copy()
            frame.paste(b.crop((640, 0, 1280, 720)), (640, 0))
            ImageDraw.Draw(frame).line((640, 0, 640, 720), fill=MINT, width=2)
            label(frame, LABELS[0])
            label(frame, LABELS[1], right=True)
            label(frame, 'Misma cámara   /   Capturas por pasos', y=654, font=SMALL)
            write(frame, RATE if i in (0, len(points)-1) else 6)
        label(frame, '© Intendencia de Montevideo · © OpenStreetMap y colaboradores, ODbL', y=598, font=SMALL)
        write(frame, 2*RATE)


if __name__ == '__main__':
    parser = ArgumentParser()
    parser.add_argument('root', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--only', choices=[*ROUTES, 'gallery'])
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    if args.only in (None, 'gallery'):
        gallery(args.root, args.output)
    for track in ROUTES:
        if args.only in (None, track):
            film(args.root, args.output, track)
