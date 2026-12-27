"""Controlled A/B of the live pedestrian controller and the 18-person street."""

from capture import (
    HERE,
    ROOT,
    WEB,
    prepare,
    base64,
    json,
    shutil,
    os,
    subprocess,
    threading,
    partial,
    ThreadingHTTPServer,
    Path,
    TemporaryDirectory,
    sync_playwright,
)
from play_motion import Quiet, DEST
import sys


def baseline(site):
    folder = site / "base"
    folder.mkdir()
    subprocess.run(
        [
            "git",
            "archive",
            "--format=tar",
            "e00d95e",
            "web/src",
            "art/characters/crowd/levels.mjs",
            "-o",
            str(folder / "base.tar"),
        ],
        cwd=ROOT,
        check=True,
    )
    subprocess.run(["tar", "xf", "base.tar"], cwd=folder, check=True)
    dest = folder / "art/characters/diversity"
    dest.mkdir(parents=True)
    for file in HERE.glob("*.mjs"):
        shutil.copy(file, dest)
    with (folder / "web/src/sidewalk-behavior.mjs").open("a") as f:
        f.write("\nexport function startWalking() {}\n")
    subprocess.run(
        [
            WEB / "node_modules/.bin/esbuild",
            dest / "viewer.mjs",
            "--bundle",
            "--format=esm",
            f"--outfile={site}/before.js",
        ],
        env=dict(os.environ, NODE_PATH=str(WEB / "node_modules")),
        check=True,
    )


def shoot(site, folder):
    with ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(Quiet, directory=site)
    ) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        for name, frames in [
            ("group", 450),
            ("after", 105),
            ("before", 105),
            ("run-before", 75),
            ("run-after", 75),
        ]:
            if (len(sys.argv) > 2 and name not in sys.argv[2:]) or (folder / f"{name}.json").exists():
                continue
            page = browser.new_page()
            if name.endswith("before"):
                page.route(
                    "**/viewer.js",
                    lambda r: r.fulfill(path=site / "before.js", content_type="text/javascript"),
                )
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            page.evaluate("start(2,'urban')")
            page.evaluate("name=>setup(name)", name)
            for i in range(frames):
                data = page.evaluate("i=>shot(i)", i)
                (folder / f"{name}-{i:03}.jpg").write_bytes(base64.b64decode(data))
                if not i % 50:
                    print(name, i, flush=True)
            (folder / f"{name}.json").write_text(json.dumps(page.evaluate("measure()")))
            page.close()
        browser.close()
        server.shutdown()


def encode(folder):
    DEST.mkdir(exist_ok=True, parents=True)
    for file, sources, fps, count in [
        ("giro", ["old", "new"], 12, 60),
        ("pausa", ["before", "after"], 15, 105),
        ("carrera", ["run-before", "run-after"], 15, 75),
        ("grupo", ["group"], 15, 450),
        ("recorrido", ["route"], 12, 72),
    ]:
        args = ["ffmpeg", "-y", "-loglevel", "error"]
        for source in sources:
            assert len(list(folder.glob(f"{source}-[0-9][0-9][0-9].jpg"))) == count, source
            args += ["-framerate", str(fps), "-i", str(folder / f"{source}-%03d.jpg")]
        if len(sources) == 2:
            filters = []
            for i, (title, color) in enumerate([("ANTES", "white"), ("MOVIMIENTO V4", "0x91f4d9")]):
                filters.append(
                    f"[{i}:v]pad=iw:ih+40:0:40:0x10242c,drawtext=text='{title}':"
                    f"x=16:y=11:fontsize=16:fontcolor={color}[p{i}]"
                )
            args += ["-filter_complex", ";".join(filters + ["[p0][p1]hstack=inputs=2"])]
        subprocess.run(
            args
            + [
                "-c:v",
                "libx264",
                "-threads",
                "2",
                "-pix_fmt",
                "yuv420p",
                "-crf",
                "21" if file == "grupo" else "17",
                "-movflags",
                "+faststart",
                DEST / f"{file}.mp4",
            ],
            check=True,
        )


if __name__ == "__main__":
    folder = Path(sys.argv[1]).resolve()
    if "--encode" in sys.argv:
        encode(folder)
        sys.exit()
    with TemporaryDirectory() as tmp:
        site = Path(tmp)
        prepare(site)
        baseline(site)
        shoot(site, folder)
