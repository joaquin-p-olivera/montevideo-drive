"""Record three controlled impacts and a group reel with the production rigs."""
from capture import (
    base64, shutil, subprocess, threading, partial, SimpleHTTPRequestHandler,
    ThreadingHTTPServer, Path, TemporaryDirectory, sync_playwright, OUT, prepare, WEB
)
import sys

DEST = OUT.parent / "fisica-v1"
SHOTS = ["roce", "frontal", "lateral", "grupo"]
LABELS = ["ROCE    /    6 km/h", "FRONTAL    /    15 km/h", "ESQUINA DELANTERA    /    30 km/h"]


def encode(site, name):
    labels = LABELS if name == "grupo" else [LABELS[SHOTS.index(name)]]
    filters = [
        f"drawtext=text='{label}':x=19:y=16:fontsize=14:fontcolor=white:"
        f"box=1:boxborderw=8:boxcolor=0x112731@0.88:enable='between(n,{200*i},{200*i+199})'"
        for i, label in enumerate(labels)
    ]
    subprocess.run([
        "ffmpeg", "-y", "-loglevel", "error", "-framerate", "20",
        "-i", site / f"{name}-%03d.jpg", "-vf", ",".join(filters),
        "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", DEST / f"{name}.mp4"
    ], check=True)


def record(site):
    shutil.copyfile(WEB / "public/models/buceo/hatch-street.glb", site / "car.glb")
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=site))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
        )
        page = browser.new_page()
        page.on("pageerror", lambda e: print(e, flush=True))
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        page.evaluate("start(2,'impact')")
        for name in sys.argv[1:] or SHOTS:
            mode = SHOTS.index(name)
            for i in range([110, 170, 170, 600][mode]):
                data, hip, speed = page.evaluate("args=>shot(...args)", [mode, i])
                (site / f"{name}-{i:03}.jpg").write_bytes(base64.b64decode(data))
                if i % 10 == 0:
                    print(name, i, [round(x, 2) for x in hip], speed, flush=True)
            encode(site, name)
        browser.close()
    server.shutdown()


if __name__ == "__main__":
    DEST.mkdir(exist_ok=True)
    with TemporaryDirectory() as tmp:
        site = Path(tmp)
        prepare(site)
        record(site)
