"""Desktop map and GPS smoke test. Run after npm run build."""
import os
from pathlib import Path

from playwright.sync_api import sync_playwright
from visual import serve


def check(browser, url):
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.set_default_timeout(200000)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    quality = os.getenv("NAV_QUALITY", "high")
    page.goto(f"{url}?test=1&hour=14&quality={quality}&physics=rapier", wait_until="domcontentloaded")
    page.wait_for_function("window.appReady === true")
    keys = page.keyboard
    modal = page.locator("#city-map")
    places = modal.locator(".places button")

    def nav():
        return page.evaluate("app.navigation()")

    def capture(name):
        if out := os.getenv("NAV_SCREENSHOTS"):
            page.screenshot(path=Path(out) / f"nav-{name}.png")

    capture("drone")
    keys.press("m")
    places.filter(has_text="Playa del Buceo").click()
    assert nav()["status"] == "active"
    keys.press("m")
    keys.press("c")
    page.evaluate("app.render()")
    assert nav()["status"] == "active" and 230 < nav()["remaining"] < 280, nav()
    page.evaluate("app.drive(-34.42,116.59,-.91)")
    keys.press("m")
    assert modal.is_visible() and places.count() == 17
    keys.press("f")
    keys.press("c")
    assert page.evaluate("app.onFoot().mode") == "car"
    places.filter(has_text="Paseo de la rambla").click()
    assert nav()["status"] == "active", nav()
    # Keep the test valid as Data Engineering fills gaps in the network.
    for name in ("Parador", "Parada Verdi"):
        places.filter(has_text=name).click()
        if nav()["status"] == "unreachable":
            assert "Sin ruta" in modal.locator("footer p").inner_text()
        else:
            assert nav()["status"] == "active" and nav()["remaining"] > 0, (name, nav())
    places.filter(has_text="Playa del Buceo").click()
    route = nav()
    assert route["status"] == "active" and route["mode"] == "car", route
    assert 170 < route["remaining"] < 240 and route["walkDistance"] > 5, route
    assert route["turn"] == "arrive", route
    capture("map")
    keys.press("Escape")
    assert not modal.is_visible()
    assert "Playa del Buceo" in page.locator("#mapbox").inner_text()
    capture("car")
    keys.press("f")
    page.evaluate("app.render()")
    assert nav()["mode"] == "walk" and nav()["status"] == "active", nav()
    assert 205 < nav()["remaining"] < 280, nav()
    capture("walk")
    page.locator(".nh-open").click()
    assert modal.is_visible()
    modal.locator("footer button").click()
    assert nav()["status"] == "idle"
    modal.locator("canvas").click()
    assert nav()["destination"]
    keys.press("m")
    assert not modal.is_visible()
    assert not errors, errors
    page.close()
    print("GPS OK · desktop, car, walk, unavailable routes, free destination, cancel")


with serve(Path(__file__).resolve().parents[1] / "public") as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                 args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    check(browser, url)
    browser.close()
