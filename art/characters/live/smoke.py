"""Test the standard WebGL build with Web Audio unavailable."""

import shutil

from playwright.sync_api import sync_playwright

with sync_playwright() as api:
    browser = api.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    )
    page = browser.new_page(viewport={"width": 480, "height": 270})
    page.set_default_timeout(240000)
    page.add_init_script("window.AudioContext=undefined")
    page.goto(
        "http://127.0.0.1:8792/play.html?test=1&renderer=webgl&quality=ultra&hour=16",
        wait_until="commit",
    )
    page.wait_for_function("window.ready||window.failed")
    page.locator("#start").click()

    def tick():
        return page.evaluate(
            "()=>{study.tick(1/30);return study.reactions().find(p=>p.id===0)}"
        )

    tick()
    page.keyboard.down("h")
    assert tick()["reason"] == "horn"
    for _ in range(11):
        page.keyboard.down("h")
        row = tick()
    assert row["startle"] > 0.5
    page.keyboard.up("h")
    page.evaluate('window.dispatchEvent(new Event("blur"))')
    assert tick()["reason"] != "horn"
    page.keyboard.press("h")
    page.keyboard.press("Escape")
    assert page.evaluate("study.reactions().length") == 0
    page.keyboard.press("h")
    page.locator("#resume").click()
    page.wait_for_function('!document.querySelector("#options").open')
    assert tick()["reason"] != "horn"
    browser.close()
