"""Capture the same survey stations in two Play builds."""

import json
import math
import os
import sys
from pathlib import Path

from .showcase import serve, sync_playwright


def station(x, y, angle):
    c, s = math.cos(angle), math.sin(angle)
    return lambda u, v, z: [x + c * u + s * v, y + s * u - c * v, z]


r = station(-111.71, 192.99, 0.559)
d = station(-212.29, 129.87, -1.02)
views = {
    "r03": r(-0.2, 3.14, 16.45) + r(-0.2, 6.14, 15.65),
    "r45": r(-2.32, 4.02, 16.47) + r(-0.2, 6.14, 15.65),
    "r15": r(-7, -5.2, 16.65) + r(-3, 9, 16.7),
    "road": r(-17, 1.6, 17.05) + r(-14, 1.6, 15.35),
    "d03": d(43.27, 2.14, 23.1) + d(43.27, 5.14, 21.7),
    "d45": d(45.39, 3.02, 23.15) + d(43.27, 5.14, 21.7),
    "d15": d(31.5, 0, 22.45) + d(46.5, 1.4, 21.4),
}
starts = {
    "r40": dict(zip(("x", "y", "heading"), r(-35, 1.45, 0.559))),
    "d40": dict(zip(("x", "y", "heading"), d(8.5, 0, -1.02))),
}


def capture(root, out):
    out.mkdir(parents=True, exist_ok=True)
    with serve(root / "public") as host, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"),
            args=[
                "--enable-unsafe-webgpu",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--enable-features=Vulkan",
                "--use-vulkan=swiftshader",
            ],
        )
        page = browser.new_page(viewport={"width": 480, "height": 270})
        page.set_default_timeout(900000)
        page.on("console", lambda m: print(m.text[:500]) if m.type == "error" else None)
        page.on("pageerror", lambda e: print(e))
        page.add_init_script("""{
          const submit = GPUQueue.prototype.submit;
          GPUQueue.prototype.submit = function(buffers) {
            window.lastQueue = this;
            return submit.call(this,buffers);
          };
        }""")
        page.goto(
            host
            + "play.html?test=1&renderer=webgpu&quality=high&vehicle=gt&hour=12&weather=clear&exposure=fixed&fps=30",
            wait_until="commit",
        )
        page.wait_for_function("window.ready||window.failed")
        if page.evaluate("!!window.failed"):
            raise RuntimeError("Play failed to load")
        page.locator("#start").click()
        if os.getenv("MOTION"):
            page.set_viewport_size({"width": 640, "height": 360})
            page.evaluate("window.dispatchEvent(new Event('resize'))")
            page.evaluate("p=>study.frame(-1,0,1,p)", starts["r40"])
            for i in range(36):
                data = page.evaluate(
                    """async ([p,t])=>{
                  await lastQueue.onSubmittedWorkDone();
                  const begin=performance.now();
                  const {player,width,height}=await study.frame(-1,t,1,p);
                  await lastQueue.onSubmittedWorkDone();
                  return {ms:performance.now()-begin,player,width,height,...study.work()};
                }""",
                    [starts["r40"], (i % 12 + 1) / 3],
                )
                print(i, data["ms"], data["player"]["distance"], data["calls"])
                (out / f"{i:02}.json").write_text(json.dumps(data))
                page.screenshot(path=out / f"{i:02}.jpg", quality=93)
            browser.close()
            return
        page.add_style_tag(content="body.hide>*:not(#world){display:none!important}")
        page.evaluate("document.body.classList.add('hide')")
        page.set_viewport_size({"width": 1280, "height": 720})
        page.evaluate("window.dispatchEvent(new Event('resize'))")
        for key, pose in {**views, **starts}.items():
            print(key)
            if key in starts:
                page.evaluate("document.body.classList.remove('hide')")
                state = page.evaluate("p=>study.frame(-1,0,1,p)", pose)
            else:
                state = page.evaluate("p=>study.view(p)", pose)
            assert state["webgpu"] and state["width"] == 1280
            page.screenshot(path=out / (key + ".jpg"), quality=95)
            (out / (key + ".json")).write_text(
                json.dumps([state, page.evaluate("study.work()")])
            )
        browser.close()


if __name__ == "__main__":
    capture(*map(Path, sys.argv[1:]))
