"""Headless screenshots of the web demo (SwiftShader WebGL), with console error capture.

Serve web/public first (npm run serve), then: python3 tools/screenshots.py [&query] [view ...]
"""
import asyncio
import json
import logging
import os
import sys
from pathlib import Path

from playwright.async_api import async_playwright

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
log = logging.getLogger("shoot")

URL = "http://localhost:" + __import__("os").environ.get("PORT", "8765") + "/index.html?test=1" + (sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].startswith("&") else "")
OUT = Path(__file__).resolve().parent.parent / "shots"

# name -> list of JS calls run before the screenshot
VIEWS = {
    "brazo_rivera": ["app.eye(-86,177,2,-96,185,4)"],
    "brazo_rambla": ["app.eye(60,-57,2,74,-49,4)"],
    "ceda_verdi": ["app.eye(-50.5,108.7,2.2,-39,114,1.9)"],
    "ceda_asamblea": ["app.eye(-412,110,2,-418,104,2)"],
    "limite_rivera": ["app.eye(312,436,2,305.83,436.23,2)"],
    "limite_rambla": ["app.eye(365,65.6,1.9,373,62,2)"],
    "limite_batlle": ["app.eye(-455,126,1.8,-464.6,131.5,2)"],
    "limite_batlle_sur": ["app.eye(-535,208,1.9,-530,204,2)"],
    "ceda_velazco_rivera": ["app.eye(206,404,1.8,208,391,2)"],
    "acceso_9_junio": ["app.eye(307,95,2,301,76,1.8)"],
    "ceda_velazco_verdi": ["app.eye(251,310,1.8,256.17,299.86,2)"],
    "ceda_ramos": ["app.eye(-210,388,1.8,-219.13,382.96,2)"],
    "ceda_arrascaeta": ["app.eye(94,234,1.9,98.38,228.34,2)"],
    "ceda_ramos_oeste": ["app.eye(-239,358,1.9,-231.29,361.82,2)"],
    "detalle_seto": ["app.eye(-1.5,74,2.5,-13.6,65.1,2.4)"],
    "detalle_arco": ["app.eye(3.2,62.6,2.5,14.5,70.9,3.6)"],
    "detalle_brisas": ["app.eye(-67.3,163.4,2.3,-77,156.3,2.6)"],
    "detalle_casa": ["app.eye(-402.44,239.86,1.7,-406.66,245.45,1.65)"],
    "detalle_acceso": ["app.eye(-299.58,69.74,1.7,-296.13,63.65,1.65)"],
    "detalle_toldo": ["app.eye(164.77,266.76,1.7,172.71,270.99,2.2)"],
    "detalle_garaje": ["app.eye(130.08,141.12,1.7,125.84,146.69,1.65)"],
    "detalle_rambla": ["app.eye(261,45,2,339,97,16)"],
    "detalle_torre": ["app.eye(305,67,2.4,335,98,16)"],
    "detalle_casa_lateral": ["app.eye(-405.0,237.95,1.65,-406.66,245.45,1.5)"],
    "detalle_acceso_lateral": ["app.eye(-296.5,71.48,1.7,-296.13,63.65,1.65)"],
    "detalle_hastial": ["app.eye(6.6,58.1,2,18,65.9,3.8)"],
    "tata_rivera": ["app.hour(14)", "app.eye(-112.07,188.84,2.1,-105.55,179.98,2.6)"],
    "tata_solano": ["app.hour(14)", "app.eye(-86.69,186.41,2.2,-95.33,181.29,2.4)"],
    "farmashop_rivera": ["app.hour(14)", "app.eye(-116.85,190.29,2.2,-125.74,202.37,3)"],
    "farmashop_solano": ["app.hour(14)", "app.eye(-114.33,225.67,2,-125.01,216.56,3)"],
    "tata_esquina": ["app.hour(14)", "app.eye(-100.62,193.54,2,-99.91,184.13,2.9)"],
    "placa_solano": ["app.hour(14)", "app.eye(-94,193.6,2,-97.93,190.65,2.72)"],
    "placa_verdi": ["app.hour(14)", "app.eye(-38.5,112,2,-35.81,108.09,2.7)"],
    "semaforo_rivera": ["app.hour(14)", "app.eye(-89,179.8,1.8,-94.34,187.09,3.4)"],
    "cruce_rivera": ["app.hour(14)", "app.eye(-85.5,198.4,1.8,-97,191,2.9)"],
    "solano_auto": ["app.hour(14)", "app.eye(-73,167,1.65,-68,139,3)"],
    "solano_san_pedro": ["app.hour(14)", "app.eye(-51.5,140,2.3,-59,134.5,3)"],
    "solano_olaplex": ["app.hour(14)", "app.eye(-45.6,132,3,-35.5,139.6,4)"],
    "solano_celosia": ["app.hour(14)", "app.eye(-57,148,3,-69,139,6)"],
    "solano_noche": ["app.hour(21)", "app.eye(-68,162,2.5,-79,159,2.9)"],
    "solano_brisas": ["app.hour(14)", "app.eye(-67.3,163.4,2.3,-77,156.3,2.6)"],
    "solano_casas": ["app.hour(14)", "app.eye(-1.5,74,2.5,-13.6,65.1,2.4)"],
    "solano_arco": ["app.hour(14)", "app.eye(3.2,62.6,2.5,14.5,70.9,3.6)"],
    "solano_locales": ["app.hour(14)", "app.eye(-72,169.9,2.5,-80.9,163.4,2.8)"],
    "solano_optica": ["app.hour(14)", "app.eye(-47.1,136.1,2.4,-55.2,130.1,3)"],
    "solano_torre": ["app.hour(14)", "app.eye(-88,201,3,-127,208,12)"],
    "solano_curva": ["app.hour(14)", "app.eye(-107,224,5,-128,216,14)"],
    "solano_express": ["app.hour(14)", "app.eye(-77.6,175.7,3,-91.6,177.9,3)"],
    "solano_rivera_este": ["app.hour(14)", "app.eye(-81.6,220,3,-71.8,199.9,5)"],
    "solano_rivera_oeste": ["app.hour(14)", "app.eye(-163.4,157.3,3,-173.4,171,9)"],
    "solano_norte": ["app.hour(14)", "app.eye(-147.6,265.8,3,-142.3,277.1,6)"],
    "solano_verdi_este": ["app.hour(14)", "app.eye(-8.8,134.5,3,-22.6,133,4)"],
    "solano_bocatti": ["app.hour(14)", "app.eye(-29.5,115.5,3,-37.3,97.4,4)"],
    "solano_plaza": ["app.hour(14)", "app.eye(16.9,49.1,3,2,45.6,5)"],
    "solano_rambla": ["app.hour(14)", "app.eye(47.4,.8,3,73.6,-6,7)"],
    "solano_verdi": ["app.hour(14)", "app.eye(-44,132,3,-54,126,3)"],
    "solano_centro": ["app.hour(14)", "app.eye(-66,160,3,-52,172,4)"],
    "solano_terraza": ["app.hour(14)", "app.eye(-78,177,3,-65,186,5)"],
    "solano_porton": ["app.hour(14)", "app.eye(-63,155,3,-75,151,3)"],
    "solano_sur": ["app.hour(14)", "app.eye(-73,167,2.6,-68,139,6)"],
    "solano_panaderia": ["app.hour(14)", "app.eye(-68,161,2.5,-77,156,3)"],
    "solano_este": ["app.hour(14)", "app.eye(-58,139,3,-42,150,5)"],
    "solano_oeste": ["app.hour(14)", "app.eye(-62,148,3,-69,139,6)"],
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
        browser = await p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'), args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                                                "--ignore-gpu-blocklist"])
        page = await browser.new_page(viewport={"width": width, "height": height})
        errors = []
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: (errors if m.type in ("error", "warning") else []).append(f"{m.type}: {m.text}")
                or (m.type == "info" and log.info("console: %s", m.text)))
        await page.goto(URL)
        await page.wait_for_function("window.appReady === true", timeout=480000)
        if os.getenv("HIDE_HUD") == "1":
            await page.add_style_tag(content=".panel, #touch { display: none !important; }")
        for name in names:
            for call in VIEWS[name]:
                if "%s" in call:
                    spot = SPOTS[name]
                    call = call % spot
                await page.evaluate(call)
            await page.wait_for_timeout(300)
            await page.screenshot(path=f"{OUT}/{name}.png", timeout=300000)
            log.info("shot %s %s", name, json.dumps(await page.evaluate("app.info()")))
        log.info("render info: %s", json.dumps(await page.evaluate("app.info()")))
        for row in await page.evaluate("app.stats()"):
            log.info("mesh %s", row)
        for e in errors[:30]:
            log.warning(e)
        await browser.close()


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith('&')] or list(VIEWS)
    asyncio.run(main(args, int(os.getenv("SHOT_WIDTH", "1280")), int(os.getenv("SHOT_HEIGHT", "760"))))
