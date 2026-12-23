"""Render the player's legacy and GLB shapes with identical paint and light."""
import argparse
import base64
from contextlib import ExitStack
from io import BytesIO
from pathlib import Path
import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont, ImageStat

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from visual import serve, sync_playwright

TYPES = {'suv': 'SUV', 'sedan': 'Sedán', 'hatch': 'Compacto'}
WIDTH, HEIGHT = 1280, 720
FRAMES, FPS = 36, 12
VERSIONS = ('before', 'after')


def render(page, model, angle, matte):
    pair = []
    for level in VERSIONS:
        uri = page.evaluate('p=>draw(p)', dict(type=model, level=level, angle=angle, matte=matte))
        image = Image.open(BytesIO(base64.b64decode(uri.split(',')[1]))).convert('RGB')
        assert image.size == (WIDTH, HEIGHT)
        assert ImageStat.Stat(image.convert('L')).stddev[0] > 10
        pair.append(image)
    return pair


def assemble(pair, model, matte=False):
    canvas = Image.new('RGB', (2608, 852), '#101920')
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.truetype('DejaVuSans-Bold.ttf', 24)
    title = 'Silueta mate' if matte else 'Vista de estudio'
    draw.text((16, 14), f'Montevideo Drive    /    {TYPES[model]}    /    {title}', font=font)
    for image, x, label, ink in zip(pair, (16, 1312), ('ANTES', 'DESPUÉS'), ('#c3d5e3', '#79edc8')):
        draw.text((x, 62), label, font=font, fill=ink)
        canvas.paste(image, (x, 106))
    return canvas


def encoder(stack, path, size):
    return stack.enter_context(subprocess.Popen([
        'ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
        '-s', '%dx%d' % size, '-framerate', str(FPS), '-i', '-', '-an', '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p', '-threads', '1', '-preset', 'veryfast', '-crf', '15',
        '-movflags', '+faststart', str(path)], stdin=subprocess.PIPE))


def review(out, video):
    out.mkdir(exist_ok=True, parents=True)
    errors = []
    with ExitStack() as stack:
        root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        (root/'models').symlink_to(Path('public/models').resolve(), target_is_directory=True)
        (root/'index.html').write_text('<!doctype html><link rel="icon" href="data:,"><body><script type="module" src="studio.js"></script>')
        subprocess.run(['node_modules/.bin/esbuild', 'tools/coachwork/studio.mjs', '--bundle',
                        '--format=esm', '--outfile='+str(root/'studio.js')], check=True)
        url = stack.enter_context(serve(root))
        pw = stack.enter_context(sync_playwright())
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                     args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        stack.callback(browser.close)
        page = browser.new_page(viewport={'width': WIDTH, 'height': HEIGHT})
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.goto(url)
        page.wait_for_function('window.ready !== undefined')
        assert page.evaluate('window.ready')
        for model in TYPES:
            for matte, angle in [(True, 90), (True, 35), (False, 35), (False, 145)]:
                pair = render(page, model, angle, matte)
                name = f'{model}-{"clay" if matte else "paint"}-{angle}.jpg'
                assemble(pair, model, matte).save(out/name, quality=95, subsampling=0)
            print('checked', model, flush=True)
        if video:
            writers = [encoder(stack, out/(key+'.mp4'), (WIDTH, HEIGHT)) for key in VERSIONS]
            writers.append(encoder(stack, out/'pair.mp4', (2608, 852)))
            for model in TYPES:
                for i in range(FRAMES):
                    pair = render(page, model, 24+132*i/(FRAMES-1), False)
                    for w, image in zip(writers, [*pair, assemble(pair, model)], strict=True):
                        w.stdin.write(image.tobytes())
                    if i % 6 == 0:
                        print(model, i, flush=True)
            for w in writers:
                w.stdin.close()
                if w.wait():
                    raise RuntimeError('ffmpeg failed')
        if errors:
            raise RuntimeError(errors[0][:800])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('out', type=Path)
    parser.add_argument('--video', action='store_true')
    args = parser.parse_args()
    review(args.out, args.video)
