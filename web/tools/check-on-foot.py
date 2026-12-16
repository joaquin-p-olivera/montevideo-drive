"""Desktop vehicle / pedestrian round trip. Run after npm run build."""
import os
from math import dist
from pathlib import Path

from playwright.sync_api import sync_playwright
from visual import serve


def check(browser, url, physics, vehicle, quality):
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.set_default_timeout(240000)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    if physics == "fallback":
        page.route("**/rapier-pilot.mjs*", lambda route: route.abort())
    page.goto(f"{url}?test=1&hour=14&traffic=12&people=160&vehicle={vehicle}"
              f"&quality={quality}&physics={physics}", wait_until="domcontentloaded")
    page.wait_for_function("window.appReady === true")
    assert page.evaluate("document.documentElement.dataset.physics") == physics
    keys = page.keyboard

    def state(seconds=0):
        return page.evaluate("t => app.onFoot(t)", seconds)

    # Rivera, near a clear section of the surveyed two-way lane.
    page.evaluate("app.drive(322,439.34,-2.662,0)")
    keys.down("Space")
    keys.press("f")
    keys.up("Space")
    start = state(.6)
    assert start["mode"] == "walk" and start["parked"] and start["visible"], start
    assert start["canEnter"] and start["grounded"]
    page.evaluate("app.render()")
    assert "Subir" in page.locator("#interaction").inner_text()
    keys.press("c")
    assert state()["mode"] == "drone"
    keys.press("c")
    assert state(.6)["mode"] == "walk"
    keys.down("Space")
    jump = state(.35)
    keys.up("Space")
    assert not jump["grounded"] and jump["pos"]["z"] > start["pos"]["z"] + .45
    keys.press("f")
    assert state(1)["grounded"] and state()["mode"] == "walk"
    keys.down("w")
    assert state(.85)["speed"] > 1
    keys.up("w")
    assert not state(.25)["canEnter"]
    keys.press("f")
    assert state()["mode"] == "walk"
    keys.down("s")
    state(.85)
    keys.up("s")
    back = state(.35)
    assert back["car"] == start["car"] and back["canEnter"], back
    assert dist(list(start["pos"].values()), list(back["pos"].values())) < .15
    keys.press("f")
    page.evaluate("app.render()")
    assert state()["mode"] == "car" and not state()["visible"]
    keys.press("f")
    assert state(.6)["mode"] == "walk"
    keys.down("Shift")
    keys.down("w")
    assert state(1.05)["speed"] > 4
    keys.up("w")
    keys.up("Shift")
    page.mouse.move(600, 400)
    page.mouse.down()
    page.mouse.move(830, 380, steps=4)
    page.mouse.up()
    assert abs(state(.5)["yaw"] - start["yaw"]) > .35
    assert not errors, errors
    page.close()
    print("Round trip OK", physics, vehicle, quality, flush=True)


if __name__ == "__main__":
    with serve(Path("public").resolve()) as base, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROMIUM"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        check(browser, base, "rapier", "sedan", "high")
        check(browser, base, "js", "van", "ultra")
        check(browser, base, "fallback", "hatch", "high")
        browser.close()
