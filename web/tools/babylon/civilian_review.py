"""Record a 720p side-by-side of the two commuters with the same studio camera."""
import base64
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright
from migration import WEB, serve


def record(output):
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
        root = Path(folder)
        for name in ['commuter.glb.gz', 'outfits.jpg', 'rocketbox/civilian.glb']:
            shutil.copy(WEB/'public/models/buceo'/name, root)
        (root/'index.html').write_text('<canvas width="1280" height="720"></canvas>'
                                       '<script type="module" src="scene.js"></script>')
        subprocess.run([WEB/'node_modules/.bin/esbuild', WEB/'tools/babylon/civilian-study.js',
                        '--bundle', '--format=esm', '--outfile='+str(root/'scene.js')], check=True)
        with serve(root) as url:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
            page = browser.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append(m.text[:220]) if m.type == 'error' else None)
            page.goto(url+'index.html')
            page.wait_for_function('!!window.frame', timeout=180000)
            for i in range(216):
                image = page.evaluate('t=>frame(t)', i/24)
                if errors:
                    raise RuntimeError(errors)
                (root/f'{i:03}.jpg').write_bytes(base64.b64decode(image))
                if i % 36 == 0:
                    print(i, flush=True)
            browser.close()
        labels = ','.join(f"drawtext=text='{name}':fontsize=21:fontcolor=white:x={x}:y=24"
                          for name, x in [('Volume', 26), ('Rocketbox', 666)])
        subprocess.run(['ffmpeg', '-v', 'error', '-framerate', '24', '-i', str(root/'%03d.jpg'),
                        '-vf', labels, '-c:v', 'libx264', '-crf', '17', '-pix_fmt', 'yuv420p',
                        '-movflags', '+faststart', '-y', str(output/'motion.mp4')], check=True)


if __name__ == '__main__':
    record(Path(sys.argv[1]))
