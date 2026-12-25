"""Render an independent 24 Hz dual-pose review in Chromium."""
import base64
import io
from PIL import Image, ImageStat
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from migration import WEB, serve, sync_playwright


def render(out, prior=None):
    out.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        if prior:
            shutil.copy(prior, root/"prior.glb.gz")
            for key in ('commuter','resident'):
                shutil.copy(WEB/'public/models/buceo'/(key+'.glb.gz'),root)
            (root/'fit.html').write_text('<canvas width=1920 height=1080></canvas><script type=module src="fit.js"></script>')
            subprocess.run([WEB/'node_modules/.bin/esbuild', WEB/'tools/babylon/fitting-study.js',
                            '--bundle', '--format=esm', '--outfile='+str(root/'fit.js')], check=True)
        shutil.copy(WEB/'public/models/buceo/runner.glb.gz', root)
        shutil.copy(WEB/'public/models/buceo/outfits.jpg',root)
        (root/'index.html').write_text('<canvas width=1280 height=720></canvas><script type=module src="pose.js"></script>')
        subprocess.run([WEB/'node_modules/.bin/esbuild', WEB/'tools/babylon/pose-study.js',
                        '--bundle', '--format=esm', '--outfile='+str(root/'pose.js')], check=True)
        with serve(root) as url, sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
            page = browser.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append(m.text[:220]) if m.type == 'error' else None)
            if prior:
                page.goto(url+'fit.html')
                page.wait_for_function('!!window.turn',timeout=180000)
                for name, angle in [('front',0),('back',3.14159265)]:
                    raw = base64.b64decode(page.evaluate('a=>turn(a)',angle))
                    with Image.open(io.BytesIO(raw)) as image:
                        assert image.size == (1920,1080)
                        for left in (0,640,1280):
                            assert ImageStat.Stat(image.crop((left,0,left+640,1080)).convert('L')).stddev[0]>15
                    (out/(name+'.jpg')).write_bytes(raw)
            page.goto(url+'index.html'+('?prior' if prior else ''))
            page.wait_for_function('!!window.takePose', timeout=180000)
            for i in range(144):
                image = page.evaluate('i=>takePose(i)', i)
                if errors:
                    raise RuntimeError(errors)
                raw = base64.b64decode(image)
                if i % 12 == 0:
                    with Image.open(io.BytesIO(raw)) as frame:
                        for x in (0,640):
                            patch = frame.crop((x+100,120,x+540,640))
                            if ImageStat.Stat(patch.convert("L")).stddev[0] < 12:
                                raise ValueError(f"Missing actor in frame {i}")
                (root/f'f{i:03}.jpg').write_bytes(raw)
                if i % 24 == 0:
                    print('Pose', i, flush=True)
            browser.close()
        target = out/'pose.mp4'
        labels = ['drawbox=x=639:y=0:w=2:h=720:c=white@0.45:t=fill']
        for text, x in [('VOLUME' if prior else 'FILM', 28), ('STREET LIFE' if prior else 'VOLUME', 668)]:
            labels.append(f'drawtext=text={text}:x={x}:y=28:fontsize=22:fontcolor=white:box=1:boxborderw=8:boxcolor=black@0.65')
        subprocess.run(['ffmpeg','-loglevel','error','-y','-framerate','24','-i',str(root/'f%03d.jpg'),
                        '-vf',','.join(labels),'-c:v','libx264','-crf','17','-threads','2','-pix_fmt','yuv420p',
                        '-movflags','+faststart',str(target)],check=True)
        video = json.loads(subprocess.check_output(['ffprobe','-v','error','-of','json','-show_streams',str(target)]))['streams'][0]
        assert (video['width'], video['height'], int(video['nb_frames'])) == (1280, 720, 144)


if __name__ == '__main__':
    render(Path(sys.argv[1]), *sys.argv[2:])
