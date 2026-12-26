"""Film one real walker on Play. Run after npm run build:babylon."""
import csv
import math
from capture import (
    Image, ImageDraw, ImageFont, OUT, WEB, Path, SimpleHTTPRequestHandler,
    TemporaryDirectory, ThreadingHTTPServer, partial, shutil, subprocess,
    sync_playwright, threading,
)

DEST = OUT.parent / "reparto-urbano"
FPS = 18


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def record(page, frames):
    page.wait_for_function("window.ready || window.failed", timeout=240000)
    page.locator("#start:enabled").click(timeout=120000)
    page.keyboard.press("v")
    for _ in range(10):
        page.evaluate("study.view([-105,185,19,-115,180,18])")
        actor = page.evaluate("study.roster().find(a => a.id === 0)")
        if actor:
            break
    assert actor and actor["key"] == "f11", actor
    rows = []
    for i in range(90):
        u = min(1, i / 82)
        d = 2.45 + 77.55 * (1 - u) ** 1.7
        angle = .72 - .14 * (1 - d / 80) ** 2
        x, y, z = (actor[k] for k in ("x", "y", "z"))
        view = [x + d * math.cos(angle), y + d * math.sin(angle),
                z + 1.43 + .028 * d, x, y, z + 1]
        page.evaluate("([v,dt])=>study.view(v,dt)", [view, 1 / FPS if i else 0])
        actor = page.evaluate("study.roster().find(a => a.id === 0)")
        assert actor and actor["mesh"] == (rows or [actor])[0]["mesh"]
        rows.append(actor)
        page.screenshot(path=str(frames / f"{i:03}.jpg"), quality=94, timeout=90000)
        if i % 10 == 0:
            print(i, actor, flush=True)
    return rows


def encode(rows, frames):
    levels = {p["lod"]: p["triangles"] for p in rows}
    assert levels[2] < levels[1] < levels[0]
    assert abs(rows[0]["distance"] - 80) < .01 and rows[-1]["distance"] < 3
    assert len({(p["id"], p["mesh"], p["key"]) for p in rows}) == 1
    DEST.mkdir(parents=True, exist_ok=True)
    font = ImageFont.truetype("DejaVuSans-Bold.ttf", 14)
    with (DEST / "track.csv").open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["frame", *rows[0]], lineterminator="\n")
        writer.writeheader()
        for i, row in enumerate(rows):
            writer.writerow(dict(frame=i, **row))
            im = Image.open(frames / f"{i:03}.jpg").convert("RGB")
            draw = ImageDraw.Draw(im, "RGBA")
            draw.rounded_rectangle((14, 14, 244, 47), 6, fill=(4, 21, 26, 218))
            draw.text((25, 22), row["name"].upper(), (137, 241, 210), font=font)
            d = f"{row['distance']:.1f}".replace(".", ",")
            draw.text((79, 22), f"{d} m    /    LOD {row['lod']}", "white", font=font)
            im.save(frames / f"{i:03}.png")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-framerate", str(FPS),
                    "-i", str(frames / "%03d.png"), "-c:v", "libx264", "-crf", "16",
                    "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(DEST / "80m.mp4")],
                   check=True)


if __name__ == "__main__":
    handler = partial(Quiet, directory=str(WEB / "public"))
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=shutil.which("chromium"),
                args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage"])
            page = browser.new_page(viewport={"width": 768, "height": 432})
            page.on("pageerror", lambda error: print(error, flush=True))
            page.goto(f"http://127.0.0.1:{server.server_port}/play.html?test=1&hour=15",
                      wait_until="domcontentloaded", timeout=90000)
            rows = record(page, Path(tmp))
            browser.close()
        server.shutdown()
        encode(rows, Path(tmp))
