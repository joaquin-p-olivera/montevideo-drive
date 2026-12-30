"""Extra angle check of the same hinges on F11 and M12, outside of Play."""
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import subprocess
import sys
import threading
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

from capture import prepare


def review(site, output, active):
    prepare(site)
    handler = partial(SimpleHTTPRequestHandler, directory=site)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'),
                                     args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        page = browser.new_page()
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        page.evaluate("mode=>start(2,mode)", "ragdoll" if active else "balance")
        for i in range(120):
            data = page.evaluate('t=>balanceShot(t)', i/24)
            (site / f'{i:03}.jpg').write_bytes(base64.b64decode(data))
        browser.close()
        server.shutdown()
    title = "RAGDOLL ACTIVO" if active else "PRUEBA DE RIG"
    labels = [
        "drawbox=x=0:y=0:w=iw:h=88:color=0x0b1c27@0.94:t=fill",
        "drawtext=text='ATRÁS    /    F11':fontcolor=white:fontsize=31:x=44:y=28",
        "drawtext=text='LATERAL    /    M12':fontcolor=white:fontsize=31:x=w-tw-44:y=28",
        f"drawtext=text='P3D    ·    {title}':fontcolor=0x88f1d8:fontsize=25:x=(w-tw)/2:y=33",
    ]
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', '24', '-i', site/'%03d.jpg',
                    '-vf', ','.join(labels), '-an', '-c:v', 'libx264', '-crf', '19',
                    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output], check=True)


if __name__ == '__main__':
    with TemporaryDirectory() as directory:
        review(Path(directory), sys.argv[1], '--active' in sys.argv[2:])
