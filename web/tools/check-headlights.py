"""Reproduce the parked-car glare report at Rivera at 21:30."""
import argparse
import base64
import json
import logging
import os
from pathlib import Path

from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright
from visual import serve


def check(page, url, args):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.set_default_timeout(360000)
    page.add_init_script("""let seed=42;
        Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);""")
    query = ("?test=1&quality=ultra&hour=21.5&weather=clear&season=summer"
             "&vehicle=suv&traffic=0&people=0&fps=0")
    page.goto(url + query + ("&riveraLab=all" if args.lab else ""), wait_until="commit")
    page.wait_for_function("window.appReady===true")
    page.wait_for_load_state("networkidle")
    page.evaluate("""() => {
        const spots = [];
        __scene.traverse(o => { if (o.isSpotLight) spots.push(o); });
        if (spots.length !== 1) throw Error('Recheck player spotlight selection');
        window.playerBeam = spots[0];
    }""")
    results = {}

    def capture(name, command, active):
        page.evaluate(command)
        image, power, calls = page.evaluate("""() => [
            document.querySelector('#app canvas').toDataURL(), playerBeam.intensity, app.info().calls
        ]""")
        assert not errors, errors[:2]
        path = args.out / (name + ".png")
        path.write_bytes(base64.b64decode(image.split(",")[1]))
        gray = Image.open(path).convert("L")
        value = dict(power=power, calls=calls, mean=round(ImageStat.Stat(gray).mean[0], 2),
                     bright=sum(gray.histogram()[220:]))
        results[name] = value
        logging.info("%s %s", name, value)
        assert ImageStat.Stat(gray).stddev[0] > 5
        if not args.baseline:
            assert (power > 0) == active, (name, value)

    def interact(park):
        page.keyboard.down("Space")
        page.keyboard.press("f")
        page.keyboard.up("Space")
        assert bool(page.evaluate("app.onFoot().parked")) == park
        if not args.baseline:
            assert page.evaluate("playerBeam.intensity === 0") == park

    capture("drive", "app.drive(-114.54,193.92,-.937,0)", True)
    interact(True)
    # The drone can inspect a parked vehicle without moving the character.
    tata = "app.eye(-108.85,183.48,1.88,-101.33,182.14,1.64)"
    capture("tata", tata, False)
    if args.baseline:
        # Isolate only the beam on the old build. Restore through the clock.
        capture("off", "playerBeam.intensity=0;" + tata, False)
        page.evaluate("app.hour(21.5)")
    capture("reverse", "app.eye(-102.1,185.3,1.85,-117,195.8,1.3)", False)
    page.keyboard.press("c")
    interact(False)
    capture("close", "app.drive(-106.9,183.2,2.206,0)", True)
    capture("road", "app.drive(-134.8,252.5,-.939,0)", True)
    capture("more", "app.drive(-91,193,2.19,0)", True)
    capture("cross", "app.drive(-86.56,196.92,-.937,0)", True)
    interact(True)
    capture("corner", "app.eye(-86.46,190.47,1.72,-80.59,189.76,1.74)", False)
    capture("day", "app.hour(12)", False)
    (args.out / "metrics.json").write_text(json.dumps(results, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path)
    parser.add_argument("--public", type=Path, default=Path("public"))
    parser.add_argument("--baseline", action="store_true")
    parser.add_argument("--lab", action="store_true")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with serve(args.public.resolve()) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        # Keep desktop controls (including F) at the smaller capture resolution.
        page = browser.new_page(screen={"width": 1920, "height": 1080},
                                viewport={"width": 840, "height": 440})
        check(page, url, args)
        browser.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
