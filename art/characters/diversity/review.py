"""Fitted portraits and walking detail reel. Run after npm run build:babylon."""
from capture import (
    OUT, Path, TemporaryDirectory, ThreadingHTTPServer, SimpleHTTPRequestHandler,
    partial, threading, sync_playwright, prepare, base64, shutil, subprocess,
)


def review(site):
    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=site)
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        for street in (False, True):
            page = browser.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            page.evaluate("value=>start(3,value)", street)

            def frame(name, *args):
                data = page.evaluate("args=>review(...args)", args)
                (site / name).write_bytes(base64.b64decode(data))

            if not street:
                for i, angle in enumerate([.48, .36, .42, .54, .47, .58, .37, .4]):
                    frame(f"{i}.jpg", i, .32, angle, 1.59)
                frame("pack.jpg", 3, .32, 2.28, 1.59)
                print(page.evaluate("measure()"), flush=True)
            else:
                for shot, (index, angle) in enumerate([(2,.24), (4,.41), (3,1.68), (7,.27)]):
                    for i in range(50):
                        u = i / 49
                        frame(f"walk{shot*50+i:03}.jpg", index, i/20, angle+.81*u, 1.85+.58*u)
                    print("shot", shot, flush=True)
            page.close()
        browser.close()
    server.shutdown()
    subprocess.run([
        "ffmpeg", "-loglevel", "error", "-y", "-framerate", "20", "-i",
        site / "walk%03d.jpg", "-c:v", "libx264", "-crf", "19",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", OUT / "detalle.mp4",
    ], check=True)


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        site = Path(tmp)
        prepare(site)
        review(site)
