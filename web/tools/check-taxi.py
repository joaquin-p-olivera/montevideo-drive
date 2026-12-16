"""Desktop taxi cycle with the real scene, GPS, vehicle controller and HUD."""
import os
from pathlib import Path

from playwright.sync_api import sync_playwright
from visual import serve


def check(browser, url, quality):
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.set_default_timeout(200000)
    errors = []
    page.on("pageerror", lambda exc: (errors.append(str(exc)), print(exc)))
    page.on("console", lambda msg: print(msg.text[:200]) if msg.type == "error" else None)
    page.goto(f"{url}?test=1&traffic=0&hour=14&quality={quality}&physics=rapier", wait_until="domcontentloaded")
    page.wait_for_function("window.appReady === true")
    assert page.evaluate("document.documentElement.dataset.physics") == "rapier"
    keys = page.keyboard
    hud = page.locator("#taxi-hud")

    def state(seconds=0):
        return page.evaluate("t => app.taxi(t)", seconds)

    def drive(stop):
        # Follow Solano with the normal keyboard inputs and the real Rapier
        # controller. The fixed-step test clock leaves the AI fleet frozen.
        page.evaluate("""stop => {
          const target = app.taxi().job[stop];
          const held = new Set();
          function press(code, down) {
            if (held.has(code) === down) return;
            if (down) held.add(code);
            else held.delete(code);
            document.body.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {code, bubbles:true}));
          }
          let last = app.onFoot().car;
          for (let i = 0; i < 500; i++) {
            const { car:[x,y], heading } = app.onFoot();
            const gap = Math.hypot(target.x-x, target.y-y);
            const speed = Math.hypot(last[0]-x,last[1]-y)*10;
            if (gap < 5 && speed < .1) {
              for (const code of held) press(code, false);
              return;
            }
            // Aim just off the central line between the parked vehicles.
            const offset = (x+65.61)*Math.sin(-.931)-(y-158.41)*Math.cos(-.931);
            const aim = gap < 12 ? Math.atan2(target.y-y,target.x-x) : -.931+Math.atan2(offset-.1,8);
            const error = Math.atan2(Math.sin(aim-heading), Math.cos(aim-heading));
            const brake = gap < 3.4 + speed*speed/24;
            press('KeyW', !brake && speed < 7.5);
            press('KeyA', !brake && error > .03);
            press('KeyD', !brake && error < -.03);
            press('Space', brake);
            last = [x,y];
            app.taxi(.1);
          }
          throw Error('Failed to reach '+stop);
        }""", stop)

    def gps():
        return page.evaluate("app.navigation()")

    def capture(name):
        if out := os.getenv("TAXI_SCREENSHOTS"):
            page.evaluate("app.render()")
            page.screenshot(path=Path(out) / f"taxi-{quality}-{name}.png")

    keys.press("c")
    page.evaluate("app.render()")
    assert hud.is_visible()
    keys.press("t")
    start = state()
    print("Request", start["job"]["pickup"]["name"], start["job"]["dropoff"]["name"])
    assert start["phase"] == "pickup" and gps()["status"] == "active"
    assert start["job"]["dropoff"]["name"] == "Playa del Buceo"
    capture("request")
    keys.press("m")
    assert page.locator("#city-map").is_visible()
    assert page.locator("#city-map footer button").is_hidden()
    assert page.locator("#city-map .places button").first.is_disabled()
    keys.press("Escape")
    keys.press("c")
    keys.press("f")
    assert page.evaluate("app.onFoot().mode") == "car"
    keys.press("k")
    assert state()["phase"] == "cancelled" and gps()["status"] == "idle"
    hud.locator('[data-action="retry"]').click()
    assert state()["job"] == start["job"]
    drive("pickup")
    assert state(1.3)["phase"] == "boarding"
    assert "Lucía" in page.locator("#taxi-dialogue").inner_text()
    capture("boarding")
    assert state(1.9)["phase"] == "ride"
    assert gps()["destination"]["name"] == start["job"]["dropoff"]["name"]
    capture("ride")
    drive("dropoff")
    assert state(1.5)["phase"] == "exiting"
    capture("exit")
    done = state(1.8)
    print("Receipt", done["phase"], done["reward"], done["balance"])
    assert done["phase"] == "complete" and done["reward"] == done["balance"] > 0
    assert state(1)["trips"] == 1 and gps()["status"] == "idle"
    capture("receipt")
    keys.press("t")
    assert state()["phase"] == "pickup" and state()["index"] == 1
    assert state()["passenger"] == "Nico"
    keys.press("k")
    keys.press("k")
    assert state()["phase"] == "idle" and state()["balance"] == done["reward"]
    assert not errors, errors
    page.close()
    print("Taxi OK", quality)


with serve(Path(__file__).resolve().parents[1] / "public") as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                 args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    check(browser, url, os.getenv("TAXI_QUALITY", "high"))
    browser.close()
