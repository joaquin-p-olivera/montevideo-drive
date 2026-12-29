"""Compare Play submissions with identical input, without timing a software GPU."""
import json
from PIL import Image, ImageChops, ImageStat


def sample(browser, root, out, spatial):
    page = browser.new_page(viewport={"width": 960, "height": 540})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text[:500]) if m.type == "error" else None)
    page.set_default_timeout(300000)
    url = root + f"play.html?test=1&quality=ultra&hour=12&fps=30&spatial={spatial}"
    page.goto(url, wait_until="commit")
    page.wait_for_function("window.ready || window.failed")
    if errors or page.evaluate("!!window.failed"):
        raise RuntimeError(errors or "Play did not start")
    page.locator("#start").click()
    page.add_style_tag(content="body>*:not(#world){display:none!important}")
    frames = []
    for step in range(126):
        if step == 0:
            page.evaluate("study.passage(0)")
            page.keyboard.down("w")
        else:
            if step in (53, 95):
                page.keyboard.up("w" if step == 53 else "d")
                page.keyboard.down("d" if step == 53 else "w")
            if step not in (65, 125):
                page.evaluate("study.tick(1/30)")
                continue
            page.evaluate("study.keyframe(1/30)")
        # Allow pending sector arrivals and settle at the same camera pose.
        page.evaluate("study.settle()")
        state = page.evaluate("study.settle()")
        if not state["webgpu"] or state["network"]["errors"] or errors:
            raise RuntimeError(errors or state["network"])
        work = page.evaluate("study.work()")
        pose = {k: state[k] for k in ("player", "width", "height", "cars", "people", "motionAA")}
        frames.append(dict(step=step, pose=pose, work=work))
        page.screenshot(path=out / f"spatial-{spatial}-{step}.png")
    page.close()
    return frames


def compare_play(browser, root, out):
    before = sample(browser, root, out, 0)
    after = sample(browser, root, out, 1)
    for a, b in zip(before, after):
        if a["pose"] != b["pose"]:
            raise RuntimeError(("Play views diverged", a, b))
        step = a["step"]
        first, second = [Image.open(out / f"spatial-{i}-{step}.png").convert("RGB") for i in (0, 1)]
        delta = ImageStat.Stat(ImageChops.difference(first, second))
        if not max(ImageStat.Stat(second).var):
            raise RuntimeError("Empty Play image")
        print("Play spatial", step, "indices/calls before and after",
              [(f["work"]["activeIndices"], f["work"]["calls"]) for f in (a, b)],
              "instances", b["work"].get("instances"), "RGB mean abs", delta.mean, flush=True)
    (out / "play-spatial.json").write_text(json.dumps(dict(before=before, after=after), indent=2))
