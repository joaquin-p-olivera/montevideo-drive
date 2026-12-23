"""Compare WebGL, the previous WebGPU desktop and a candidate build offline."""
import argparse
from base64 import b64encode
import json
from shutil import copyfile
from math import cos, pi
from pathlib import Path
from zipfile import ZipFile

from PIL import ImageDraw

from films import RATE, MINT, SMALL, label, writer
from integral_films import HD, FULL, picture
from migration import cameras, CONDITIONS, STREETSCAPE, RESIDENTIAL
from facade_audit import audit
from migration_films import NAMES

ENGINES = ('three', 'before', 'after')
LABELS = ('Three.js  /  WebGL', 'Babylon  /  Anterior', 'Babylon  /  Nuevo')
VIEWS = dict(NAMES)
for period, names in CONDITIONS.items():
    for key in names:
        VIEWS[period+'-'+key] = NAMES[key]
HOMES = {'day-'+k: title for k, title in zip(RESIDENTIAL, [
    'Verdi · Fachada de ladrillo', 'Asturias', 'Asamblea', 'Ramos', 'Solano López · Sur'])}
TRACKS = {
    'centro': ['rivera', 'more', 'day-more', 'solano', 'day-verdi', 'verdi', 'night-verdi', 'night-rivera'],
    'costa': ['day-rambla', 'rambla', 'playa'],
}


def title(key):
    condition = {'night': '22 h · Despejado', 'day': '16 h · Despejado'}.get(key.split('-')[0], '12 h · Tras la lluvia')
    return (HOMES[key] if key in HOMES else VIEWS[key])+'   /   '+condition


def sources(root, key, motion=False, streetscape=False, paired=False):
    if key in HOMES:
        expected = RESIDENTIAL[key[4:]]
    else:
        expected = STREETSCAPE[key][1] if streetscape else cameras(motion)[key if motion else key.split('-')[-1]]
    size = HD if motion else FULL
    paths = [root/'before/three'/key, root/'before/babylon'/key, root/'after/babylon'/key]
    if paired:
        paths = paths[1:]
    for i, path in enumerate(paths, start=int(paired)):
        row = json.loads(path.with_suffix('.json').read_text())
        state = row['state']
        if tuple(row['camera']) != tuple(expected) or (state['width'], state['height']) != size:
            raise ValueError(path)
        if i and (not state['webgpu'] or state['network']['errors'] or state['network']['pending']):
            raise ValueError(path)
    return paths


def album(root, output, streetscape=False):
    template = Path(__file__).with_name('migration.html').read_text()
    rows, inline = [], []
    with ZipFile(output/'Buceo-1080p.zip', 'w') as bundle:
        for key in (STREETSCAPE if streetscape else VIEWS):
            files, embedded = [], []
            for name, path in zip(ENGINES, sources(root, key, streetscape=streetscape)):
                image = path.with_suffix('.jpg')
                picture(image, FULL)
                files.append(name+'/'+image.name)
                bundle.write(image, files[-1])
                bundle.write(path.with_suffix('.json'), name+'/'+key+'.json')
                embedded.append('data:image/jpeg;base64,'+b64encode(image.read_bytes()).decode())
            for row, values in [(rows, files), (inline, embedded)]:
                row.append([STREETSCAPE[key][0] if streetscape else title(key), values[1], values[2], values[0]])
        bundle.writestr('index.html', template.replace('SCENES_HERE', json.dumps(rows)))
    (output/'Buceo-comparador.html').write_text(template.replace('SCENES_HERE', json.dumps(inline)))


def sweep(write, images, caption):
    for a, b in [(0, 1), (1, 2)]:
        if images[a] is None:
            continue
        for k in range(3*RATE):
            t = min(1, max(0, (k/RATE-.66)/1.68))
            x = round(640*(1+cos(pi*t)))
            frame = images[b].copy()
            if x:
                frame.paste(images[a].crop((0, 0, x, 720)), (0, 0))
            if 0 < x < 1280:
                ImageDraw.Draw(frame).line((x, 0, x, 720), fill=MINT, width=3)
            if x > 265:
                label(frame, LABELS[a])
            if x < 1015:
                label(frame, LABELS[b], right=True)
            label(frame, caption, y=654, font=SMALL)
            write(frame)


def paired_route(root, keys, write):
    # Keep each view at native resolution. The split is fixed while the
    # camera moves. Every frame on the right has an identical left pose.
    for i, key in enumerate(keys):
        paths = sources(root, key, motion=True, paired=True)
        before, after = [picture(p.with_suffix('.jpg'), HD) for p in paths]
        frame = after.copy()
        frame.paste(before.crop((0, 0, 640, 720)), (0, 0))
        ImageDraw.Draw(frame).line((640, 0, 640, 720), fill=MINT, width=2)
        label(frame, LABELS[1])
        label(frame, LABELS[2], right=True)
        label(frame, f'Misma cámara   /   Capturas por pasos   ·   {i+1:02} de {len(keys)}', y=654, font=SMALL)
        write(frame, RATE if i in (0, len(keys)-1) else 7)
    return frame


def film(root, output, track, paired=False, desktop=False, triple=False):
    with writer(output/('Buceo-'+track+'-720p.mp4')) as write:
        for key in TRACKS[track] + (list(HOMES) if desktop and track == "centro" else []):
            paths = sources(root, key, paired=desktop and not triple)
            frames = [picture(p.with_suffix('.jpg'), FULL) for p in paths]
            if desktop:
                if not triple:
                    frames.insert(0, None)
                engines = ENGINES if triple else ENGINES[1:]
                for name, path in zip(engines, paths, strict=True):
                    folder = output/'stills'/name
                    folder.mkdir(parents=True, exist_ok=True)
                    for suffix in ('.jpg', '.json'):
                        copyfile(path.with_suffix(suffix), folder/(key+suffix))
            sweep(write, frames, title(key))
        keys = [k for k in cameras(True) if k.startswith(track+'-')]
        if paired:
            frame = paired_route(root, keys, write)
        else:
            for side, name in enumerate(LABELS):
                for i, key in enumerate(keys):
                    path = sources(root, key, True)[side]
                    frame = picture(path.with_suffix('.jpg'), HD)
                    label(frame, name, right=side == 2)
                    label(frame, f'Misma cámara   /   Capturas por pasos   ·   {i+1:02} de {len(keys)}', y=654, font=SMALL)
                    write(frame, RATE if i in (0, len(keys)-1) else 6)
        label(frame, '© Intendencia de Montevideo · © OpenStreetMap y colaboradores, ODbL', y=598, font=SMALL)
        write(frame, 2*RATE)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('root', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--only', choices=['album', 'streetscape', *TRACKS])
    parser.add_argument('--paired-travel', action='store_true',
                        help='Use synchronized Babylon travel and keep all three fixed references')
    parser.add_argument('--desktop-only', action='store_true',
                        help='Package matched WebGPU base and head captures without a WebGL baseline')
    parser.add_argument('--triple', action='store_true',
                        help='Prepend the matched legacy WebGL reference to the WebGPU wipes')
    args = parser.parse_args()
    if args.triple and not args.desktop_only:
        parser.error('--triple requires --desktop-only')
    args.output.mkdir(exist_ok=True, parents=True)
    if args.desktop_only:
        if args.only and args.only not in TRACKS:
            parser.error('--desktop-only requires a route or both routes')
        for track in TRACKS:
            if not args.only or args.only == track:
                film(args.root, args.output, track, paired=True, desktop=True, triple=args.triple)
        if not args.only:
            audit(args.output/'stills')
            if args.triple:
                template = Path(__file__).with_name('migration.html').read_text()
                rows = [[title(key), *(f'{version}/{key}.jpg' for version in ('before','after','three'))]
                        for key in [*VIEWS, *HOMES]]
                (args.output/'stills/index.html').write_text(template.replace('SCENES_HERE', json.dumps(rows)))
            for key in ('cloudy', 'cloudy-msaa', 'rain'):
                path = args.root/'after'/'babylon'/key
                if path.with_suffix('.jpg').exists():
                    picture(path.with_suffix('.jpg'), FULL)
                    for ext in ('.jpg', '.json'):
                        copyfile(path.with_suffix(ext), args.output/'stills'/'after'/(key+ext))
        raise SystemExit(0)
    if args.only == 'streetscape':
        album(args.root,args.output,True)
        with writer(args.output/'Buceo-streetscape-720p.mp4') as write:
            for key,(caption,_) in STREETSCAPE.items():
                paths=sources(args.root,key,streetscape=True)
                frames=[picture(p.with_suffix('.jpg'),FULL) for p in paths]
                sweep(write,frames,caption)
            label(frames[-1],'© Intendencia de Montevideo · © OpenStreetMap y colaboradores, ODbL',y=654,font=SMALL)
            write(frames[-1],2*RATE)
    if args.only in (None, 'album'):
        album(args.root, args.output)
    for route in TRACKS:
        if args.only in (None, route):
            film(args.root, args.output, route, args.paired_travel)
