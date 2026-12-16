"""Pair replay frames by camera and encode side-by-side and stacked H.264 reviews."""
import argparse
from contextlib import contextmanager, ExitStack
import json
from pathlib import Path
from statistics import median
import subprocess

from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageStat

TITLES = {
    'coast': 'Playa Buceo · Rambla hacia Solano López',
    'north': 'Solano López · Verdi hacia Rivera',
    'rivera': 'Av. Rivera · aproximación a TaTa y Grido',
    'more': 'Rivera · vereda frente a More Buceo',
    'verdi': 'More Buceo · hacia Verdi',
}
SURFACE_TITLES = {
    'north': 'Solano López · desde Verdi hacia Rivera',
    'more': 'Solano López · fachadas y vehículos estacionados',
    'rivera': 'Rivera y Solano López · última luz sobre las copas',
    'verdi': 'De More Buceo hacia Verdi · reflejo del cielo',
    'coast': 'Playa Buceo · orilla del Río de la Plata',
}
BG, BLUE, GREEN = '#111c26', '#bdd1e3', '#68e9c8'


def validate(a, b, key):
    if a.get('surface',False) != b.get('surface',False):
        raise ValueError(f'{key} differs in route')
    for field in ('hour', 'weather', 'fps', 'width'):
        if a[field] != b[field]:
            raise ValueError(f'{key} differs in {field}')
    for i, (left, right) in enumerate(zip(a['frames'], b['frames'], strict=True)):
        for field in ('pose', 'camera'):
            if left[field] != right[field]:
                raise ValueError(f'{key} frame {i} differs in {field}')


@contextmanager
def encoder(dest, size, fps):
    with subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo',
                           '-pixel_format', 'rgb24', '-video_size', '%dx%d' % size,
                           '-framerate', str(fps), '-i', '-', '-an', '-c:v', 'libx264',
                           '-threads', '1', '-crf', '15', '-preset', 'veryfast',
                           '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(dest)],
                          stdin=subprocess.PIPE) as proc:
        try:
            yield lambda image: proc.stdin.write(image.tobytes())
        finally:
            proc.stdin.close()
    if proc.returncode:
        raise RuntimeError(f'ffmpeg failed for {dest}')


def layout(size, stacked, header, info, font):
    w, h = size
    frame = Image.new('RGB', (w+32, 2*h+176) if stacked else (2*w+48, h+132), BG)
    draw = ImageDraw.Draw(frame)
    draw.text((16, 12), header, font=font, fill='white')
    draw.text((16, 39), info, font=font, fill=BLUE)
    positions = [(16, 106), (16, h+150) if stacked else (w+32, 106)]
    for (x, y), label, color in zip(positions, ['ANTES', 'DESPUÉS'], [BLUE, GREEN]):
        draw.text((x, y-31), label, font=font, fill=color)
    return frame, positions


def compare(args):
    args.out.mkdir(parents=True, exist_ok=True)
    report = {}
    data = {}
    shots = args.shots or list(SURFACE_TITLES if args.surface else TITLES)
    titles = SURFACE_TITLES if args.surface else TITLES
    for key in shots:
        a, b = [json.loads((root/key/'frames.json').read_text()) for root in (args.before, args.after)]
        validate(a, b, key)
        if args.surface != a.get('surface', False):
            raise ValueError('select --surface only for matching surface captures')
        if args.surface and (a['width'], a['fps'], len(a['frames'])) != (1280, 8, 14):
            raise ValueError(f'incomplete or incompatible 720p capture for {key}')
        data[key] = (a, b)
    w, fps = a['width'], a['fps']
    size = w, w*9//16
    if w < 480 or w % 32:
        raise ValueError('use a capture width of at least 480, multiple of 32')
    font = ImageFont.truetype(args.font, min(w//32, 20))
    with ExitStack() as stack:
        videos = {}
        for n, (key, (a, b)) in enumerate(data.items(), 1):
            if (a['width'], a['fps']) != (w, fps):
                raise ValueError('resolution and cadence must match across shots')
            count = len(a['frames'])
            title = f'{n:02}    {titles[key]}'
            weather = 'Tras la lluvia' if a['weather']=='wet' else 'Despejado'
            time = '%02d:%02d' % divmod(round(a['hour']*60), 60)
            info = f'Buceo    /    Ultra    /    {time}    /    {weather}'
            panels = {name:layout(size, name=='vertical', title, info, font)
                      for name in ('horizontal', 'vertical')}
            if not videos:
                for name in ('horizontal', 'vertical', 'antes', 'despues'):
                    shape = panels[name][0].size if name in panels else size
                    videos[name] = stack.enter_context(encoder(args.out/f'{name}.mp4', shape, fps))
                if args.surface:
                    videos['wipe'] = stack.enter_context(encoder(args.out/'cortina.mp4', size, fps))
            differences = []
            for i in range(count):
                pair = []
                for name, root in [('antes', args.before), ('despues', args.after)]:
                    with Image.open(root/key/f'{i:04}.png') as im:
                        if im.size != size:
                            raise ValueError(f'bad dimensions in {key}/{i}')
                        pair.append(im.convert('RGB'))
                    videos[name](pair[-1])
                if args.surface:
                    # Each column comes from exactly the same camera frame.
                    # Sweep across it without interpolating or upscaling.
                    x=round(w*(1-i/(count-1)))
                    wipe=pair[1].copy()
                    wipe.paste(pair[0].crop((0,0,x,size[1])))
                    draw=ImageDraw.Draw(wipe)
                    if 0<x<w:
                        draw.line((x,0,x,size[1]),fill=GREEN,width=3)
                    if x>145:
                        draw.text((22,18),'ANTES',font=font,fill='white',stroke_width=3,stroke_fill=BG)
                    if x<w-145:
                        draw.text((w-138,18),'DESPUÉS',font=font,fill=GREEN,stroke_width=3,stroke_fill=BG)
                    draw.text((22,size[1]-44),title,font=font,fill='white',stroke_width=3,stroke_fill=BG)
                    videos['wipe'](wipe)
                differences.append(sum(ImageStat.Stat(ImageChops.difference(*pair)).mean)/3)
                for name, (canvas, positions) in panels.items():
                    for image, pos in zip(pair, positions):
                        canvas.paste(image, pos)
                    ImageDraw.Draw(canvas).rectangle((16,canvas.height-13,
                        16+int((canvas.width-32)*(i+1)/count),canvas.height-10), fill=GREEN)
                    videos[name](canvas)
            report[key] = dict(frames=count, fps=fps, width=w, hour=a['hour'], weather=a['weather'],
                               flags=[a['flags'], b['flags']], meanAbsoluteRGB=sum(differences)/count,
                               **{field:[median(row['render'][field] for row in run['frames'])
                                         for run in (a, b)] for field in ('calls', 'triangles')})
    (args.out/'comparison.json').write_text(json.dumps(report, indent=2)+'\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for name in ('before', 'after', 'out'):
        parser.add_argument(name, type=Path)
    parser.add_argument('--surface',action='store_true',help='compare the 720p material route')
    parser.add_argument('--shots', nargs='+', choices=TITLES)
    parser.add_argument('--font', default='DejaVuSans-Bold.ttf')
    compare(parser.parse_args())
