"""Capture the fixed-time Babylon viewer and synthesize the horn cue."""

import base64
import json
import shutil
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[3] / "docs/art/characters/reactions"
OUT.mkdir(parents=True, exist_ok=True)
FPS = 20
with sync_playwright() as p:
    b = p.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    page = b.new_page(viewport={"width": 800, "height": 450})
    page.goto("http://127.0.0.1:8791/characters/reactions/?fixed")
    page.wait_for_function("!!window.sample", timeout=120000)
    page.add_style_tag(content="header,footer{display:none}")
    page.evaluate("""()=>{
 window.dispatchEvent(new Event("resize"))
 const out=document.createElement('canvas')
 out.width=800;out.height=486
 const ctx=out.getContext('2d')
 window.frame=([key,t])=>{

 const data=sample(key,t)
 ctx.drawImage(document.querySelector('canvas'),0,36)
 ctx.fillStyle='#112737';ctx.fillRect(0,0,800,36)
 ctx.fillStyle='#8fe3c8';ctx.font='bold 16px sans-serif'
 ctx.fillText(data.label,18,24)
 ctx.fillStyle='#faf7ed';ctx.font='14px sans-serif'
 ctx.fillText('MONTEVIDEO DRIVE     /     P3D     •     '+t.toFixed(2)+' s',485,23)
 return [out.toDataURL('image/jpeg',.94).split(',')[1],data]
 }
 }""")
    metrics = {}
    for key, (_, duration, start, _) in page.evaluate("shots").items():
        metrics[key] = []
        audio = []
        if start <= 3.3 < start + duration:
            delay = round((3.3 - start) * 1000)
            horn = f"aevalsrc=0.095*(sin(2*PI*410*t)+sin(2*PI*512*t)+0.24*sin(2*PI*820*t)):d=0.32:s=44100,afade=in:d=0.018,afade=out:st=0.245:d=0.075,adelay={delay},apad=whole_dur={duration}"
            audio = ["-f", "lavfi", "-i", horn, "-c:a", "aac"]
        cmd = [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "image2pipe",
            "-framerate",
            str(FPS),
            "-vcodec",
            "mjpeg",
            "-i",
            "-",
            *audio,
            "-pix_fmt",
            "yuv420p",
            "-vcodec",
            "libx264",
            "-crf",
            "18",
            "-movflags",
            "+faststart",
            str(OUT / (key + ".mp4")),
        ]
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as proc:
            for i in range(FPS * duration):
                t = i / FPS
                data, m = page.evaluate("args=>frame(args)", [key, t])
                if i % FPS == 0:
                    metrics[key].append(m["draws"])
                jpeg = base64.b64decode(data)
                if (key, t) in [
                    ("group", 5),
                    ("bus", 9),
                    ("dodge", 2.25),
                    ("group", 14),
                ]:
                    (OUT / f"{key}-{t:g}.jpg").write_bytes(jpeg)
                proc.stdin.write(jpeg)
                if i % 40 == 0:
                    print(key, t, flush=True)
        assert proc.returncode == 0
    (OUT / "draws.json").write_text(json.dumps(metrics, indent=2) + "\n")
    b.close()
