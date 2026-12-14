"""Headless screenshots of the web demo (SwiftShader WebGL), with console error capture.

Serve web/public first (npm run serve), then: python3 tools/screenshots.py [&query] [view ...]
"""
import asyncio
import json
import logging
import sys
from pathlib import Path

from playwright.async_api import async_playwright

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
log = logging.getLogger("shoot")

URL = "http://localhost:" + __import__("os").environ.get("PORT", "8765") + "/index.html?test=1" + (sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].startswith("&") else "")
OUT = Path(__file__).resolve().parent.parent / "shots"

# name -> list of JS calls run before the screenshot
VIEWS = {
    "aerial": ["app.view(170, -420, 90, -10, 240, 30)"],
    "towers": ["app.view(130, 120, 55, -1, 280, 45)"],
    "street": ["app.view(%s)"],
    "car": ["app.drive(%s, 6)"],
    "nightclose": ["app.hour(5.5)", "app.view(60, 120, 45, -1, 280, 45)"],
    "behind": ["app.view(-60, 440, 70, -1, 250, 30)"],
    "street1": ["app.streetView(0)"],
    "street2": ["app.streetView(3)"],
    "street3": ["app.streetView(6, 2.5)"],
    "rambla_top": ["app.hour(18.4)", "app.streetView(0, 45)"],
    "interiors": ["app.hour(18.4)", "app.nearTallest(25, -45, 22, 30)"],
    "interiors_low": ["app.hour(18.4)", "app.nearTallest(-90, -60, 8, 12)"],
    "facade": ["app.streetView(6, 12)"],
    "nightstreet": ["app.hour(21.5)", "app.streetView(6, 6)"],
    "shore": ["app.hour(18.4)", "app.nearTallest(150, -560, 12, -20)"],
    "sidewalk": ["app.hour(18.4)", "app.streetView(2, 1.8)"],
    "person": ["app.hour(18.4)", "app.nearPerson(5)"],
    "corner": ["app.hour(18.4)", "app.streetView(6, 2.2)"],
    "rsl": ["app.hour(17.5)", "app.sim(20)", "app.view(15, -80, 7, 84, -42, 3)"],
    "rsl_top": ["app.hour(17.5)", "app.sim(20)", "app.view(30, -110, 60, 84, -42, 0)"],
    "rambla_e": ["app.hour(17.5)", "app.sim(20)", "app.view(200, 0, 6, 300, 40, 3)"],
    "sv_rambla": ["app.hour(15.5)", "app.sim(10)", "app.eye(245, 50, 2.5, 420, 95, 6)"],
    "sv_solano1368": ["app.hour(15.5)", "app.sim(10)", "app.eye(48, 28, 2.5, 95, -45, 2)"],
    "sv_solano1420": ["app.hour(15.5)", "app.sim(10)", "app.eye(-30, 118, 2.5, -110, 250, 25)"],
    "sv_houses": ["app.hour(15.5)", "app.sim(5)", "app.eye(-81, 87, 1.7, -130, 56, 3)"],
    "sv_asturias": ["app.hour(15.5)", "app.sim(5)", "app.eye(229, 140, 1.7, 256, 86, 4)"],
    "sv_leopardi": ["app.hour(15.5)", "app.sim(5)", "app.eye(-485, 318, 1.7, -479, 378, 4)"],
    "roofs": ["app.hour(15.5)", "app.eye(-120, 60, 40, -40, 160, 10)"],
    "palms": ["app.hour(15.5)", "app.eye(150, 20, 6, 260, 70, 8)"],
    "cars_close": ["app.hour(15.5)", "app.sim(3)", "app.eye(229, 140, 1.4, 240, 118, 0.6)"],
    "close": ["app.view(-40, 230, 25, -1, 280, 40)"],
    "night": ["app.hour(21.5)", "app.view(170, -420, 90, -10, 240, 30)"],
}


SPOTS = {"street": "68.5 - 6, -35.8 - 3, 1.7 + 14.1, 68.5 + 40, -35.8 + 60, 14.1 + 8", "car": "60, -40, 1.0"}


async def main(names, width, height):
    OUT.mkdir(exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                                                "--ignore-gpu-blocklist"])
        page = await browser.new_page(viewport={"width": width, "height": height})
        errors = []
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: (errors if m.type in ("error", "warning") else []).append(f"{m.type}: {m.text}")
                or (m.type == "info" and log.info("console: %s", m.text)))
        await page.goto(URL)
        await page.wait_for_function("window.appReady === true", timeout=240000)
        for name in names:
            for call in VIEWS[name]:
                if "%s" in call:
                    spot = SPOTS[name]
                    call = call % spot
                await page.evaluate(call)
            await page.wait_for_timeout(300)
            await page.screenshot(path=f"{OUT}/{name}.png")
            log.info("shot %s %s", name, json.dumps(await page.evaluate("app.info()")))
        log.info("render info: %s", json.dumps(await page.evaluate("app.info()")))
        for row in await page.evaluate("app.stats()"):
            log.info("mesh %s", row)
        for e in errors[:30]:
            log.warning(e)
        await browser.close()


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith('&')] or list(VIEWS)
    asyncio.run(main(args, 1280, 760))
