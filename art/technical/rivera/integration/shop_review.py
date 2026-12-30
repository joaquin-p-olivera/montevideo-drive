"""Fixed Play WebGPU comparison and consecutive GT frames for F0-128."""

import json
import os
import sys
from pathlib import Path

from .dry_ground import r, serve, sync_playwright


def facade(u, out, h):
    return [
        -33.72234 - 0.59271852 * (94 + out) + 0.80540968 * (u - 29),
        116.12997 + 0.80540968 * (94 + out) + 0.59271852 * (u - 29),
        h,
    ]


cameras = {
    "front": facade(9, 10.5, 16.8) + facade(9, 0, 16.75),
    "grido": facade(2, 3, 16.5) + facade(1.8, 0, 16.32),
    "market": facade(10, 4, 16.6) + facade(12.5, 0, 16.5),
    "return": facade(22, -5, 16.45) + facade(18, -5, 16.25),
    "door": facade(5, 3, 16.55) + facade(5, 0, 16.38),
}


def capture(root, out):
    out.mkdir(exist_ok=True, parents=True)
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
        p = browser.new_page(viewport={"width": 480, "height": 270})
        p.set_default_timeout(600000)
        p.on(
            "console",
            lambda m: (
                print(m.text[:460])
                if m.type in ["warning", "error"]
                and "shop" in m.text.lower()
                or m.type == "error"
                else None
            ),
        )
        p.on("pageerror", lambda e: print(e))
        p.add_init_script(
            """{ const submit=GPUQueue.prototype.submit; GPUQueue.prototype.submit=function(buffers){window.lastQueue=this;return submit.call(this,buffers);} }"""
        )
        if os.getenv("START"):
            # Let the initial software GPU pipeline warm up before resizing.
            p.goto(host + "play.html", wait_until="commit")
            p.wait_for_function("!document.querySelector('#start').disabled")
            backend = p.locator("#backend").text_content()
            print("Backend", backend)
            assert "WebGPU" in backend
            p.set_viewport_size({"width": 1280, "height": 720})
            p.locator("#start").click()
            p.screenshot(path=out / "start.jpg", quality=95)
            p.add_style_tag(content="body>*:not(#world){display:none!important}")
            p.screenshot(path=out / "nohud.jpg", quality=95)
            browser.close()
            return
        p.goto(
            host
            + "play.html?test=1&renderer=webgpu&quality=high&vehicle=gt&hour=12&weather=clear&exposure=fixed&fps=30",
            wait_until="commit",
        )
        p.wait_for_function("window.ready||window.failed")
        assert not p.evaluate("!!window.failed")
        p.locator("#start").click()

        def resize(w):
            p.set_viewport_size({"width": w, "height": w * 9 // 16})
            p.evaluate("window.dispatchEvent(new Event('resize'))")

        def drive(s, heading=0.559):
            start = dict(zip(("x", "y", "heading"), r(s, 1.45, heading)))
            return p.evaluate("a=>study.frame(-1,0,1,a)", start)

        def snap(k, state):
            print(k, state["width"])
            assert state["webgpu"]
            p.screenshot(path=out / (k + ".jpg"), quality=95)
            (out / (k + ".json")).write_text(
                json.dumps([state, p.evaluate("study.work()")])
            )

        if os.getenv("DRIVE"):
            resize(960)
            p.add_style_tag(content="body>*:not(#world){display:none!important}")
            drive(-40)
            p.keyboard.down("w")
            p.evaluate("()=>{for(let i=0;i<129;i++)study.tick(1/60)}")
            frames = []
            for i in range(40):
                result = p.evaluate(
                    """async()=>{await lastQueue.onSubmittedWorkDone();const t=performance.now();study.tick(1/60);study.tick(1/60);const {player}=await study.keyframe(1/60);await lastQueue.onSubmittedWorkDone();return {ms:performance.now()-t,player,...study.work()}}"""
                )
                print(i, result["player"]["distance"], result["ms"])
                frames.append(result)
                p.screenshot(path=out / f"{i:02}.jpg", quality=93)
            (out / "frames.json").write_text(json.dumps(frames))
            p.keyboard.up("w")
            resize(1280)
            snap("gt40", drive(-39))
            for label, cam in {
                "case": facade(9.925, 3, 16.5) + facade(9.925, 0, 16.5),
                "angle": facade(7.804, 2.121, 16.5) + facade(9.925, 0, 16.5),
                "street": facade(9, 15, 16.8) + facade(9, 0, 16.75),
            }.items():
                snap(label, p.evaluate("v=>study.view(v)", cam))

        else:
            resize(1280)
            p.add_style_tag(content="body.hide>*:not(#world){display:none!important}")
            for label, w, hour in [
                ("day", "clear", 720),
                ("rain", "rain", 720),
                ("night", "clear", 1320),
            ]:
                p.evaluate("document.body.classList.remove('hide')")
                p.locator("#weather").select_option(w, force=True)
                p.evaluate(
                    "a=>{const h=document.querySelector('#hour');h.value=a;h.dispatchEvent(new Event('input'));for(let j=0;j<110;j++)study.tick(1/60)}",
                    hour,
                )
                p.evaluate("study.settle()")
                snap(label, drive(-12))
                snap(label + "-angle", drive(-10, 0.23))
                drive(-39)
                p.evaluate("document.body.classList.add('hide')")
                for key, cam in cameras.items():
                    if (
                        label == "day"
                        or key == "front"
                        or (label == "night" and key in ["market", "grido"])
                    ):
                        snap(label + "-" + key, p.evaluate("v=>study.view(v)", cam))
        browser.close()


if __name__ == "__main__":
    capture(*map(Path, sys.argv[1:]))
