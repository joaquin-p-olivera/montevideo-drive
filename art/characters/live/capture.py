"""Record real Buceo input and the existing street-review camera in play.html."""

import json
import shutil
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

out = Path(__file__).resolve().parents[3] / "docs/art/characters/live"
out.mkdir(parents=True, exist_ok=True)
fps = 20
with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    )
    page = browser.new_page(viewport={"width": 640, "height": 360})
    page.set_default_timeout(240000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(
        "http://127.0.0.1:8792/play.html?test=1&renderer=webgl&quality=ultra&vehicle=gt&weather=clear&hour=16&fps=30&rivera=volume&models=people",
        wait_until="commit",
    )
    page.wait_for_function("window.ready||window.failed")
    page.locator("#start").click()
    page.evaluate(
        """()=>{for(const button of document.querySelectorAll('#effects button'))if(['Sombras','Reflejo planar','Oclusión','Rebote solar'].includes(button.textContent)&&button.ariaPressed==='true')button.click()}"""
    )
    page.add_style_tag(content="body>*:not(#world){display:none!important}")
    print("ready", flush=True)
    for key, who, seconds in [("horn", 0, 3), ("traffic", 10, 4), ("drive", 0, 4)]:
        if key == "drive":
            page.evaluate("study.frame(-1,0,2)")
            page.keyboard.down("w")
        rows = []
        with subprocess.Popen(
            [
                "ffmpeg",
                "-v",
                "error",
                "-y",
                "-f",
                "image2pipe",
                "-framerate",
                str(fps),
                "-vcodec",
                "mjpeg",
                "-i",
                "-",
                "-pix_fmt",
                "yuv420p",
                "-c:v",
                "libx264",
                "-crf",
                "17",
                "-movflags",
                "+faststart",
                str(out / (key + ".mp4")),
            ],
            stdin=subprocess.PIPE,
        ) as proc:
            for i in range(seconds * fps):
                if key == "horn" and i == 15:
                    page.keyboard.press("h")
                if key == "drive" and i == 30:
                    page.keyboard.up("w")
                    page.keyboard.down("Space")
                row = page.evaluate(
                    """async ([key,dt,id])=>{
     study.tick(dt)
     const target=study.reactions().find(p=>p.id===0)
     const {x,y,z}=target
     const a={x:-98.15-(study.stats().clock-3)*1.25,y:213.9-(study.stats().clock-3)*.93,z:14}
     const eye=key==='horn'?[x+1.09,y+1.49,z+1.54,x,y,z+1.23]:
      key==='traffic'?[a.x+1.42,a.y-2.85,a.z+1.58,a.x,a.y,a.z+.86]:
      [-103.5,190.5,17.6,-108.5,187.9,16.12]
     const stats=await study.view(eye)
     const p=study.reactions().find(a=>a.id===id)
     return {time:stats.clock,cars:stats.cars,people:stats.people,rigs:stats.skinnedWalkers,v:stats.player.speed,braking:stats.player.braking,...p}
    }""",
                    [key, 1 / fps, who],
                )
                if errors:
                    raise RuntimeError(errors)
                rows.append(row)
                buf = page.screenshot(type="jpeg", quality=94)
                proc.stdin.write(buf)
                if i % 4 == 0:
                    print(key, i, row, flush=True)
        assert proc.returncode == 0
        (out / f"{key}.json").write_text(json.dumps(rows, indent=1) + "\n")
    browser.close()
