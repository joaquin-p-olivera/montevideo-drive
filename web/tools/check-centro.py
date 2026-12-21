"""Exercise both Pages entry points under a repository subpath after npm run build."""
import logging
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

from visual import serve


def check(browser, base, mobile):
    page = browser.new_page(viewport={"width": 390 if mobile else 1280, "height": 920},
                            has_touch=mobile, is_mobile=mobile)
    errors, requests = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: requests.append(request.url))
    page.on("response", lambda response: errors.append(response.url) if response.status >= 400 else None)
    # Test the actual startup links without booting the game or requiring a WebGPU adapter.
    page.route("**/app.js*", lambda route: route.fulfill(body=""))
    page.route("**/babylon/game.js*", lambda route: route.fulfill(
        body="export function startGame() {}", content_type="text/javascript"))
    page.add_init_script("Object.defineProperty(navigator,'gpu',{value:{}})")
    page.goto(base + ("?renderer=three" if mobile else "play.html"))
    assert not any("/centro/" in url for url in requests)
    page.locator('a[href="./centro/lote-1/"]').click(timeout=5000)
    assert page.url == base + "centro/lote-1/"
    page.wait_for_selector("#status", state="detached", timeout=20000)
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    assert page.locator("canvas").is_visible()
    assert page.locator("#pick option").count() == 8
    assert page.locator("#count").inner_text() == "29.572 triángulos"
    if os.getenv("CENTRO_SHOTS"):
        page.screenshot(path=f"{os.environ['CENTRO_SHOTS']}/centro-{mobile}.png", full_page=True)
    page.locator("#far").click()
    assert page.locator("#count").inner_text() == "1.700 triángulos"
    page.locator("#near").click()
    for i in range(8):
        page.select_option("#pick", index=i)
        assert page.locator("#votes a[href^='https://www.mapillary.com/app/']").count() == 3
        assert page.locator("#count").inner_text() == ("10.138" if i < 5 else "19.434") + " triángulos"
    page.locator("#next").click()
    assert page.locator("#pick").input_value() == "0"
    page.locator("#reset").click()
    assert page.locator("#count").inner_text() == "29.572 triángulos"
    assert len([url for url in requests if url.endswith(".glb")]) == 2
    assert all(url.startswith(base) for url in requests)
    assert not errors, errors
    page.close()
    logging.info("Centro review passed on %s", "mobile" if mobile else "desktop")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    with TemporaryDirectory() as folder, serve(folder) as url, sync_playwright() as api:
        (Path(folder) / "montevideo-drive").symlink_to(Path(__file__).resolve().parents[1] / "public",
                                                       target_is_directory=True)
        browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"),
                                      args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
        for small in (False, True):
            check(browser, url + "montevideo-drive/", small)
        browser.close()
