"""Use one camera path for the original animation and the contact solver."""
from compare import (
    base64, shutil, subprocess, sys, threading, partial, SimpleHTTPRequestHandler,
    ThreadingHTTPServer, Path, TemporaryDirectory, sync_playwright, OUT, prepare
)

DEST = OUT.parent / "movimiento-v5"
SHOTS = {"giro": 6, "pendiente": 6, "trote": 6, "grupo": 30}


def encode(site, name):
    args = []
    group = name == "grupo"
    for side in (["new"] if group else ["old", "new"]):
        args += ["-framerate","20","-i",site/f"{name}-{side}-%03d.jpg"]
    if not group:
        labels = [f"[{i}:v]pad=448:528:0:48:0x122632,drawtext=text='{text}':"
                  f"x=16:y=13:fontsize=18:fontcolor={color}[p{i}]"
                  for i,(text,color) in enumerate([("ANTES","white"),("MOVIMIENTO V5","0x95edce")])]
        args += ["-filter_complex",";".join(labels+["[p0][p1]hstack=inputs=2"])]
    subprocess.run(["ffmpeg","-y","-loglevel","error",*args,"-c:v","libx264",
                    "-crf","19","-pix_fmt","yuv420p","-movflags","+faststart",
                    DEST / f"{name}.mp4"],check=True)


def record(site, sides):
    server = ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=site))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"),
            args=["--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        page=browser.new_page()
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        page.evaluate("start(2,'v5')")
        for name in sys.argv[1:] or SHOTS:
            for side in sides:
                if name=="grupo" and side=="old":
                    continue
                for i in range(SHOTS[name]*20):
                    data=page.evaluate("args=>motion(...args)",[name,i,side=="new"])
                    (site/f"{name}-{side}-{i:03}.jpg").write_bytes(base64.b64decode(data))
                    if i%60==0:
                        print(name,side,i,flush=True)
            if "new" in sides:
                encode(site,name)
        browser.close()
    server.shutdown()


if __name__=="__main__":
    DEST.mkdir(exist_ok=True)
    with TemporaryDirectory() as tmp:
        site=Path(tmp)
        prepare(site)
        record(site,["old","new"])
