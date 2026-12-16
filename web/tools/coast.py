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


# Two retained shopfronts serve as negative controls.
FRONTS = {
    "26": eye(-272.68, 459.43, 2.15, -273.88, 465.93, 3.34),
    "569": eye(191.48, 256.65, 2.15, 189.38, 265.31, 3.6),
    "612": eye(142.1, 290.47, 2.15, 133.7, 288.79, 2.7),
    "986": eye(254.44, 88.37, 2.15, 243.32, 84.71, 6),
    "1017": eye(482.84, 67.78, 2.15, 485.51, 74.25, 2.85),
    "1320": eye(-114.94, 67.09, 2.15, -113.25, 60.7, 3.11),
    "762": eye(-491.71, 187.69, 2.15, -483.72, 200.81, 6),
    "181": eye(-447.07, 422.47, 2.15, -437.9, 417.25, 4.4),
    "679": eye(443.38, 341.76, 2.15, 434.04, 349.3, 2.97),
    "947": eye(-541.49, 170.01, 2.15, -544.25, 155.3, 6),
    "723": eye(162.52, 241.38, 2.15, 163.2, 232.86, 3.01),
    "1329": eye(-519.6, -67.0, 2.15, -516.75, -75.17, 3.31),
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
    parser.add_argument("--fronts", action="store_true")
    args = parser.parse_args()
    if args.fronts:
        VIEWS = FRONTS
    capture(args.public, args.out)
