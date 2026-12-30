"""Fixed Play WebGPU comparison and consecutive GT frames for F0-128."""

import gzip
import json
import os
import struct
import sys
from pathlib import Path

from .dry_ground import d, r, serve, station, sync_playwright

cameras = {
    "front": r(-4.3, 3.54, 16.55) + r(-4.3, 6.54, 15.13),
    "angle": r(-6.42, 4.42, 16.6) + r(-4.3, 6.54, 15.13),
    "slab": r(-10.6, 3.54, 16.82) + r(-10.6, 6.54, 15.34),
    "street": r(-17, -1.4, 17.14) + r(-4.3, 6.54, 15.4),
    "control": r(-0.2, 3.14, 16.45) + r(-0.2, 6.14, 15.65),
    "don": d(46.3, 0.96, 23.02) + d(46.3, 3.96, 21.65),
    "don45": d(48.42, 1.84, 23.1) + d(46.3, 3.96, 21.65),
    "don15": d(31.8, 0.12, 22.46) + d(46.3, 3.96, 21.65),
}


def healthy(root):
    # Substitute a flat 8 x 4 inner course for broken in the browser only.
    buf = bytearray((root / "public/babylon/walk-kit/slab.glb.gz").read_bytes())
    buf = bytearray(gzip.decompress(buf))
    length = struct.unpack_from("<I", buf, 12)[0]
    gltf = json.loads(buf[20 : 20 + length])
    attr = gltf["meshes"][0]["primitives"][0]["attributes"]["POSITION"]
    acc = gltf["accessors"][attr]
    view = gltf["bufferViews"][acc["bufferView"]]
    start = 28 + length + view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    for i in range(acc["count"]):
        struct.pack_into("<f", buf, start + i * view.get("byteStride", 12) + 4, 0.0)
    return gzip.compress(buf)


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
                and "walk" in m.text.lower()
                or m.type == "error"
                else None
            ),
        )
        p.on("pageerror", lambda e: print(e))
        p.on(
            "response",
            lambda a: print(a.status, a.url) if "walk-kit" in a.url else None,
        )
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
        if os.getenv("HEALTHY"):
            p.route(
                "**/walk-kit/broken.glb.gz",
                lambda route: route.fulfill(body=healthy(root)),
            )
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

        def drive(s):
            start = dict(zip(("x", "y", "heading"), r(s, 1.45, 0.559)))
            return p.evaluate("a=>study.frame(-1,0,1,a)", start)

        def snap(k, state):
            print(k, state["width"])
            assert state["webgpu"]
            p.screenshot(path=out / (k + ".jpg"), quality=95)
            (out / (k + ".json")).write_text(
                json.dumps([state, p.evaluate("study.work()")])
            )

        if os.getenv("MORTAR"):
            resize(1280)
            p.add_style_tag(content="body>*:not(#world){display:none!important}")
            for label, weather in (
                ("dry", "clear"),
                ("wet", "wet"),
                ("return", "clear"),
            ):
                p.locator("#weather").select_option(weather, force=True)
                for key in ("don", "don45"):
                    snap(
                        label + "-" + key, p.evaluate("v=>study.view(v)", cameras[key])
                    )
            # Oblique control at a surveyed curb, 61 degrees off Rivera.
            curb = station(53.468, 253.841, -0.510)
            for key, position in [
                ("oblique", curb(-3, -1.9, 9.46)),
                ("along", curb(-6, -0.6, 9.57)),
            ]:
                snap(
                    key, p.evaluate("v=>study.view(v)", position + curb(0, 1.35, 7.81))
                )
        elif os.getenv("DRIVE"):
            resize(640)
            drive(-26)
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
            p.add_style_tag(content="body>*:not(#world){display:none!important}")
            for k, v in [
                ("crack", r(-14.5, 3.54, 17.0) + r(-14.5, 6.54, 15.6)),
                ("close", r(-5.15, 5.38, 16.48) + r(-4.3, 6.54, 15.13)),
            ]:
                snap(k, p.evaluate("v=>study.view(v)", v))
        else:
            resize(1280)
            p.add_style_tag(content="body.hide>*:not(#world){display:none!important}")
            p.evaluate("document.body.classList.add('hide')")
            if os.getenv("HEALTHY"):
                for key in ("front", "angle", "street"):
                    snap(key, p.evaluate("v=>study.view(v)", cameras[key]))
                browser.close()
                return
            if os.getenv("NIGHT_ONLY"):
                p.evaluate("document.body.classList.remove('hide')")
                p.evaluate(
                    "()=>{const h=document.querySelector('#hour');h.value=1320;h.dispatchEvent(new Event('input'))}"
                )
                snap("night", drive(-12))
                browser.close()
                return
            for k, v in cameras.items():
                snap(k, p.evaluate("v=>study.view(v)", v))
            p.evaluate("document.body.classList.remove('hide')")
            snap("gt40", drive(-39))
            for k, w in [
                ("dry", "clear"),
                ("wet", "wet"),
                ("return", "clear"),
                ("night", "clear"),
            ]:
                p.locator("#weather").select_option(w, force=True)
                if k == "night":
                    p.evaluate(
                        "()=>{const h=document.querySelector('#hour');h.value=1320;h.dispatchEvent(new Event('input'))}"
                    )
                snap(k, drive(-12))
                if k == "wet":
                    p.evaluate("document.body.classList.add('hide')")
                    for key in (
                        "front",
                        "angle",
                        "street",
                        "don",
                        "don45",
                        "don15",
                        "crack",
                    ):
                        view = cameras.get(key) or r(-14.5, 3.54, 17.0) + r(
                            -14.5, 6.54, 15.6
                        )
                        snap("wet-" + key, p.evaluate("v=>study.view(v)", view))
                    p.evaluate("document.body.classList.remove('hide')")
        browser.close()


if __name__ == "__main__":
    capture(*map(Path, sys.argv[1:]))
