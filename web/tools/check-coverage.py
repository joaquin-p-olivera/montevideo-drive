"""Exercise the offline map and Pages subdirectory on desktop and touch."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from visual import serve


def check(browser, base, mobile, root):
    page = browser.new_page(
        viewport={"width": 390 if mobile else 1360, "height": 820},
        has_touch=mobile, is_mobile=mobile, device_scale_factor=2 if mobile else 1,
    )
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    # Isolate the map from the 3D renderer.
    page.route("**/babylon/civilian-game.js*", lambda route: route.fulfill(
        body="export function startGame() {}", content_type="text/javascript"))
    page.goto(base + ("?renderer=webgl" if mobile else "play.html"))
    page.locator("#coverage").click(timeout=4000)
    assert page.url == base + "cobertura/"
    page.wait_for_function("typeof unit === 'number'", timeout=4000)
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    assert page.evaluate("buildings.length && samples.length && roads.length && items.some(i=>i.layer===0)")
    if mobile:
        page.tap("#focus")
        assert page.evaluate("zoom > 1")
    if os.getenv("COVERAGE_SHOTS"):
        page.screenshot(path=f"{os.environ['COVERAGE_SHOTS']}/map-{mobile}.png")
    if mobile:
        page.tap("#toggle")
    assert page.evaluate("items.some(i=>i.layer===7 && i.panel && !i.source)")
    page.locator("#legend label").filter(has_text="PBR").locator("input").uncheck()
    assert page.evaluate("!checks[7].checked")
    page.locator("#legend label").filter(has_text="filtro de color").locator("input").uncheck()
    assert page.locator("#metrics b").count() == 5
    if mobile and os.getenv("COVERAGE_SHOTS"):
        page.screenshot(path=f"{os.environ['COVERAGE_SHOTS']}/stats.png")
    with page.expect_download(timeout=4000) as download:
        page.click("#save")
    offline = root / "Buceo.html"
    download.value.save_as(offline)
    assert offline.read_bytes() == Path("public/cobertura/index.html").read_bytes()
    if mobile:
        page.tap("#toggle")
    page.click("#focus")
    page.click("#plus")
    point = page.evaluate("""() => {
      for (const item of items.filter(i=>i.layer===0)) {
        for (let j=0;j<item.xy.length;j+=6) {
          const a=item.xy.slice(j,j+6);
          const px=width/2+((a[0]+a[2]+a[4])/30-x)*scale();
          const py=height/2+((a[1]+a[3]+a[5])/30-y)*scale();
          if (px>40 && px<width-40 && py>80 && py<height-100) return {x:px,y:py};
        }
      }
    }""")
    assert point
    canvas = page.locator("canvas")
    (canvas.tap if mobile else canvas.click)(position=point)
    assert page.locator("output strong").count(), page.locator("output").inner_text()
    page.click("#all")
    assert page.evaluate("zoom===1 && !selected")
    assert page.locator("#game").evaluate("a=>a.href") == base
    if os.getenv("GITHUB_ACTIONS"):
        page.goto(offline.as_uri())
        assert page.locator("#save").is_hidden()
        page.click("#focus", timeout=4000)
        assert page.evaluate("zoom>1")
    page.goto("about:blank")
    page.context.set_offline(True)
    page.set_content(offline.read_text(encoding="utf-8"))
    page.click("#focus", timeout=4000)
    assert page.evaluate("zoom>1 && items.length>0")
    assert not errors, errors
    page.close()


with TemporaryDirectory() as tmp, sync_playwright() as pw:
    root = Path(tmp)
    (root / "montevideo-drive").symlink_to(Path("public").resolve(), target_is_directory=True)
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    with serve(root) as url:
        for mobile in (False, True):
            check(browser, url + "montevideo-drive/", mobile, root)
    browser.close()
print("Coverage OK · desktop, touch and offline")
