"""Exercise both Pages entry points under a repository subpath after npm run build."""
import logging
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

from visual import serve


def rendered_model(page):
    # Let the viewer finish its queued render and the browser composite the new frame.
    page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))")
    return page.locator("canvas").screenshot(style="#tools, .hint { visibility: hidden !important }")


def wait_for_lot(page, target):
    # A detached loading message is also true before the document exists.
    # Wait for the target DOM before polling the viewer's loading state.
    page.wait_for_url(target, wait_until="domcontentloaded", timeout=20000)
    page.wait_for_selector("#status", state="detached", timeout=20000)


def check(browser, base, mobile):
    page = browser.new_page(viewport={"width": 390 if mobile else 1280, "height": 920},
                            has_touch=mobile, is_mobile=mobile)
    errors, requests = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: requests.append(request.url))
    page.on("response", lambda response: errors.append(response.url) if response.status >= 400 else None)
    # Test the actual startup links without booting the game or requiring a WebGPU adapter.
    page.route("**/babylon/civilian-game.js*", lambda route: route.fulfill(
        body="export function startGame() {}", content_type="text/javascript"))
    page.add_init_script("Object.defineProperty(navigator,'gpu',{value:{}})")
    page.goto(base + ("?renderer=webgl" if mobile else "play.html"))
    assert not any("/centro/" in url for url in requests)
    page.locator('a[href="./centro/lote-1/"]').click(timeout=5000)
    wait_for_lot(page, base + "centro/lote-1/")
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    assert page.locator("canvas").is_visible()
    assert page.locator("#pick option").count() == 8
    assert page.locator("#count").inner_text() == "29.572 triángulos"
    if os.getenv("CENTRO_SHOTS"):
        page.screenshot(path=f"{os.environ['CENTRO_SHOTS']}/centro-{mobile}.png", full_page=True)
    assert page.locator("#photos").inner_text() == "9 de 9"
    assert page.locator("#edits").inner_text() == "0"
    assert "incompleta" in page.locator("#limits").inner_text()
    page.locator("#original").click()
    assert page.locator("#photos").inner_text() == "4 de 4"
    page.locator("#updated").click()
    page.locator("#far").click()
    assert page.locator("#count").inner_text() == "1.700 triángulos"
    page.locator("#near").click()
    for i in range(8):
        page.select_option("#pick", index=i)
        assert page.locator("#votes a[href^='https://www.mapillary.com/app/']").count() == [3, 3, 4, 3, 3, 3, 3, 6][i]
        assert page.locator("#count").inner_text() == ("10.138" if i < 5 else "19.434") + " triángulos"
    page.locator("#next").click()
    assert page.locator("#pick").input_value() == "0"
    page.locator("#reset").click()
    assert page.locator("#count").inner_text() == "29.572 triángulos"
    assert len([url for url in requests if url.endswith(".glb")]) == 2
    page.locator('nav a[href="../lote-653/"]').click()
    wait_for_lot(page, base + "centro/lote-653/")
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    assert page.locator("#photos").inner_text() == "12 de 18"
    assert page.locator("#comparable").inner_text() == "4 de 8"
    assert page.locator("#pick").input_value() == "3"
    assert page.locator("#count").inner_text() == "6.232 triángulos"
    assert "65 %" in page.locator("#summary").inner_text()
    metric = page.locator("#metric").inner_text()
    assert "13 %" in metric and "1,24 m" in metric
    if os.getenv("CENTRO_SHOTS"):
        page.screenshot(path=f"{os.environ['CENTRO_SHOTS']}/centro653-{mobile}.png", full_page=True)
    with_overlay = rendered_model(page)
    page.locator("#show").uncheck()
    proposed = rendered_model(page)
    assert with_overlay != proposed
    assert page.locator("#votes .pair").count() == 2
    assert page.locator("#edits").inner_text() == "1"
    page.locator("#original").click()
    assert page.locator("#photos").inner_text() == "10 de 14"
    assert page.locator("#comparable").inner_text() == "3 de 8"
    assert page.locator("#pick").input_value() == "3"
    assert page.locator("#count").inner_text() == "6.224 triángulos"
    assert page.locator("#edits").inner_text() == "0"
    assert proposed != rendered_model(page)
    page.locator("#updated").click()
    assert proposed == rendered_model(page)
    page.locator("#show").check()
    for i, expected in enumerate(["1.988", "1.988", "1.402", "6.232", "6.232", "2.014", "2.014", "1.026"]):
        page.select_option("#pick", index=i)
        assert page.locator("#comparison").is_visible() == (i == 3)
        assert page.locator("#count").inner_text() == expected + " triángulos"
        assert page.locator("#votes a[href^='https://www.mapillary.com/app/']").count() == [4, 5, 3, 3, 3, 3, 3, 3][i]
    page.locator("#evidence").click()
    assert page.locator("#comparison").is_visible()
    page.locator("#far").click()
    assert page.locator("#count").inner_text() == "242 triángulos"
    page.locator("#reset").click()
    assert page.locator("#count").inner_text() == "478 triángulos"
    page.locator("#near").click()
    assert page.locator("#count").inner_text() == "12.662 triángulos"
    page.locator("#original").click()
    assert page.locator("#count").inner_text() == "12.654 triángulos"
    if os.getenv("CENTRO_SHOTS"):
        page.locator("#view").screenshot(path=f"{os.environ['CENTRO_SHOTS']}/all653-{mobile}.png")
    assert len([url for url in requests if url.endswith(".glb")]) == 5
    page.locator('nav a[href="../lote-1/"]').click()
    wait_for_lot(page, base + "centro/lote-1/")
    assert page.locator("#count").inner_text() == "29.572 triángulos"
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
