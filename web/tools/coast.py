"""Matched Ultra views for a local or baseline public build, including pedestrians."""
import argparse
import base64
import json
import os
from pathlib import Path

from PIL import Image, ImageStat
from visual import CAMERAS, serve, sync_playwright


def eye(x, y, height, lx, ly, lh):
    return f"app.eye({x},{y},{height},{lx},{ly},{lh})"


VIEWS = {
    "orilla": eye(*CAMERAS["orilla"]),
    "mar": eye(109, -81, 6, 140, -138, 3),
    "bahia": eye(140, -136, 17, 100, -72, 2),
    "bajada": eye(95, -55, 1.8, 107, -76, 2),
    "palmas": eye(114, -29, 2.5, 125, -10, 12),
    "cordon": eye(255, 59, 1.2, 244, 53, .65),
    "chile": eye(*CAMERAS["chile"]),
    "rumbo": eye(60, -12, 2, 43, 11, 2.1),
    "solano_sur": eye(*CAMERAS["solano_sur"]),
    "verdi2": eye(-25, 104, 2, -40, 124, 2.5),
    "dia": eye(*CAMERAS["arboles"]),
    "vehiculo": eye(*CAMERAS["vehiculo"]),
    "gente": "app.nearPerson(0)",
    "w": "app.weather('wet',19);" + eye(60, -12, 2, 43, 11, 2.1),
    "n": "app.weather('clear',23.75);" + eye(114, -29, 2.5, 125, -10, 12),
    "talud": "app.weather('clear',13);" + eye(*CAMERAS["talud"]),
    "tapa": eye(5, 57, 1.6, 2.7, 58.1, .2),
    "rejilla": eye(12, 57, 1.6, 14, 60, .14),
    "caja": eye(69, -26, 1.7, 67, -29, .1),
}


def capture(root, out):
    out.mkdir(parents=True, exist_ok=True)
    errors, metrics = [], {}
    with serve(root) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                     args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        page = browser.new_page(viewport={"width": 864, "height": 422})
        page.set_default_timeout(440000)
        page.add_init_script("""let seed=42;
            Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);""")
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 else None)
        page.on("requestfailed", lambda r: errors.append(f"{r.failure} {r.url}"))
        page.goto(url + "?test=1&quality=ultra&traffic=0&people=48&hour=13&weather=clear",
                  wait_until="commit")
        page.wait_for_function("window.appReady===true")
        page.wait_for_load_state("networkidle")
        assert page.locator("#quality").input_value() == "ultra"
        for name, control in VIEWS.items():
            data, info = page.evaluate("()=>{" + control + """
                ;return [document.querySelector('#app canvas').toDataURL(),app.info()]}""")
            path = out / (name + ".png")
            path.write_bytes(base64.b64decode(data.split(",")[1]))
            if info["calls"] <= 1 or max(ImageStat.Stat(Image.open(path)).stddev) < 2:
                errors.append(name + " blank or no counters")
            metrics[name] = dict(control=control, **info)
            print(name, info, flush=True)
        browser.close()
    (out / "metrics.json").write_text(json.dumps(dict(views=metrics, errors=errors), indent=2))
    if errors:
        raise RuntimeError(errors)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path)
    parser.add_argument("--public", type=Path, default=Path("public"))
    args = parser.parse_args()
    capture(args.public, args.out)
