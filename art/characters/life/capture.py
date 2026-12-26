"""Capture the fixed-time Babylon viewer and verify the accessory budgets."""

import base64
import json
import shutil
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[3] / "docs/art/characters/life"
OUT.mkdir(parents=True, exist_ok=True)
FPS = 20
with sync_playwright() as p:
    b = p.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    page = b.new_page(viewport={"width": 800, "height": 450})
    page.goto("http://127.0.0.1:8790/characters/life/?fixed")
    page.wait_for_function("!!window.sample", timeout=120000)
    page.add_style_tag(content="header,footer{display:none}")
    page.evaluate("""()=>{
 window.dispatchEvent(new Event("resize"))
 const out=document.createElement('canvas')
 out.width=800;out.height=486
 const ctx=out.getContext('2d')
 window.frame=([key,t,compare])=>{
 const off=compare?sample(key,t,false):null
 const data=sample(key,t)
 ctx.drawImage(document.querySelector('canvas'),0,36)
 ctx.fillStyle='#112737';ctx.fillRect(0,0,800,36)
 ctx.fillStyle='#8fe3c8';ctx.font='bold 16px sans-serif'
 ctx.fillText(shots[key][0],18,24)
 ctx.fillStyle='#faf7ed';ctx.font='14px sans-serif'
 ctx.fillText('MONTEVIDEO DRIVE     /     P3D     •     '+t.toFixed(2)+' s',485,23)
 return [out.toDataURL('image/jpeg',.94).split(',')[1],data,off]
 }
 }""")
    budgets = page.evaluate("budgets")
    print(budgets, flush=True)
    assert all(a <= 500 and b1 <= 150 for a, b1 in budgets)
    metrics = {"triangles": budgets, "group": []}
    for key, (_, duration, _) in page.evaluate("shots").items():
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
                data, m, off = page.evaluate(
                    "args=>frame(args)", [key, t, key == "group" and i % FPS == 0]
                )
                if m.get("sip") == 1:
                    assert m["gap"] < 0.001
                if off:
                    assert off["triangles"] == 0
                    metrics["group"].append(
                        [t, off["draws"], m["draws"], m["triangles"]]
                    )
                jpeg = base64.b64decode(data)
                if key in ("mate", "group") and t == 3:
                    (OUT / (key + ".jpg")).write_bytes(jpeg)
                proc.stdin.write(jpeg)
                if i % 40 == 0:
                    print(key, t, flush=True)
        assert proc.returncode == 0
        if key == "group":
            (OUT / "budget.json").write_text(json.dumps(metrics, indent=2) + "\n")
    b.close()
