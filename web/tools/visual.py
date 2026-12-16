"""Capture a public build or compare two captures of Montevideo Drive."""

import argparse
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

CAMERAS = {
    "orilla": [129, -118, 1.8, 154, -119, 2.5],
    "talud": [31, 18, 2, 43, 0, 2],
    "devoto": [-127,240,2,-140,234,2.7],
    "rampa_more": [-125,238,9,-139,234,2],
    "retorno_more": [-132,246,1.7,-138,232,10],
    "porton_verdi": [403.05,374.2,1.74,400.9,377.9,1.6],
    "porton_rivera": [194.26,380.78,1.74,191.63,386.17,1.6],
    "more": [-98, 191, 1.65, -122, 201, 10],
    "esquina_verdi": [115.5, 231, 1.75, 125, 226, 5.5],
    "tata": [-103, 192, 1.68, -95, 182, 2.55],
    "ramos_sur": [-398, 242, 2.2, -420, 209, 3.5],
    "verdi_ladrillo": [367, 346, 2.4, 377.8, 335.5, 5.8],
    "rivera_arrascaeta": [47, 293, 2, 23, 258, 7],
    "asturias": [149, 348, 2, 133, 319, 5],
    "pasaje": [-30, 369, 2, -55, 333, 6],
    "solano_sur": [36.4, 17.5, 2.1, 49.3, 27, 4.3],
    "chile": [154, 13, 2.1, 117, 4, 5.2],
    "asamblea": [-155.6, 283.4, 2, -170, 303, 2.6],
    "galeria": [-133, 253, 2, -113, 244, 3],
    "semaforo_solano": [-78,179,2.9,-95,203,2.9],
    "semaforo_rivera": [-73,219,4,-98,201,4],
    "diamantis": [-43,235,1.7,-56,247,5],
    "arrascaeta": [99,218,2,124,237,5],
    "este": [-53, 136, 2, -39.5, 148, 4.6],
    "banda": [-58, 146, 1.8, -45, 156, 3.6],
    "dobles": [-67, 157, 1.85, -54, 167, 3.6],
    "verdi": [119, 242, 2, 130, 230, 7],
    "riveraoeste": [-160, 157, 2, -173, 170, 9],
    "celosia": [-57, 148, 2.3, -69, 139, 6.4],
    "porton": [-62.6, 155.3, 1.8, -74.5, 147, 3.4],
    "vehiculo": [-72.55, 167.75, 1.42, -78.49, 169.62, 0.86],
    "troncos": [-80, 181, 1.55, -82, 189, 3.25],
    "arboles": [-80, 179, 1.55, -90, 191, 4.6],
    "optica": [-47.1, 136.1, 2.4, -55.2, 130.1, 3],
    "locales": [-72, 169.9, 2.5, -80.9, 163.4, 2.8],
    "rivera": [-80, 179, 2, -90, 191, 4],
    "rambla": [257, 60, 2, 245, 53, 4],
}


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        # Chromium requests a site icon independently of the game.
        if self.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def log_message(self, *args):
        pass


@contextmanager
def serve(root):
    with ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(Handler, directory=str(root))
    ) as http:
        Thread(target=http.serve_forever, daemon=True).start()
        try:
            yield f"http://127.0.0.1:{http.server_port}/"
        finally:
            http.shutdown()


def capture(root, out, quality="medium", temporal=False):
    out.mkdir(parents=True, exist_ok=True)
    errors = []
    with serve(root) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROMIUM"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        page = browser.new_page(viewport={"width": 800, "height": 450})
        page.set_default_timeout(240000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "console", lambda m: errors.append(m.text) if m.type == "error" else None
        )
        page.on(
            "response",
            lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 else None,
        )
        page.on("requestfailed", lambda r: errors.append(f"{r.failure} {r.url}"))
        page.add_init_script(
            """let seedVisual = 42;
            Math.random = () => ((seedVisual = (Math.imul(1664525,seedVisual)+1013904223)>>>0)/4294967296);"""
        )
        report = dict(
            chromium=browser.version, quality=quality, temporal=temporal, cameras={}, errors=errors
        )
        try:
            page.goto(
                url + f"?test=1&quality={quality}&hour=14&traffic={12 if temporal else 0}&people=0" + ("&taa=1&bus=1&blur=.4" if temporal else ""),
                wait_until="commit",
            )
            page.wait_for_function("window.appReady === true")
            report["ready_ms"] = page.evaluate("performance.now()")
            page.wait_for_load_state("networkidle")
            page.add_style_tag(content=".panel,#touch{display:none!important}")
            if quality == "ultra":
                if page.locator("#quality").input_value() != quality:
                    raise RuntimeError("Ultra was not selected")
                # Low viewpoints expose paving, road paint, curbs and wheel contact.
                views = {
                    "frente_pbr": [142.1, 290.47, 2.15, 133.7, 288.79, 2.7],
                    "devoto": CAMERAS["devoto"],
                    "retorno_more": CAMERAS["retorno_more"],
                    "arboles": CAMERAS["arboles"],
                    "fresno": [-81.5,180,1.55,-80.44,187.66,5.3],
                    "troncos": CAMERAS["troncos"],
                    "parrilla": CAMERAS["vehiculo"],
                    "caja": [-80.3,174,1.35,-78.49,169.62,1],
                    "verdi": CAMERAS["verdi_ladrillo"],
                    "locales": CAMERAS["locales"],
                    "rivera": CAMERAS["rivera"],
                    "more": CAMERAS["more"],
                    "esquina_verdi": CAMERAS["esquina_verdi"],
                    "calzada": [-79, 178, 1.35, -85, 187, .25],
                    "baldosas": [-72, 169.9, 1.35, -79.5, 166.5, .15],
                    "autos": [-57, 148, 1.05, -64, 143, .28],
                    "vidrio": CAMERAS["celosia"],
                    "rambla": [257, 60, 1.5, 249, 55, .5],
                    "cesped": [163, 16, .72, 158, 22, .22],
                    "orilla": CAMERAS["orilla"],
                    "talud": CAMERAS["talud"],
                    "palmeras": [114, -29, 2.5, 125, -10, 12],
                    "noche": CAMERAS["locales"],
                    "farmacia_noche": CAMERAS["more"],
                }
            else:
                views = CAMERAS
            if temporal:
                # Keep the second eye within the history radius, then teleport.
                views = {
                    "quieto": CAMERAS["arboles"],
                    "avance": [-79.9, 179, 1.55, -89.9, 191, 4.6],
                    "salto": CAMERAS["verdi_ladrillo"],
                    "omnibus": [143, 350.5, 1.6, 152, 353, 1.35],
                    "salida": [133, 341, 2.2, 143, 347, 1.55],
                    "conduccion": [-66.6, 163.05, 2.214, 1.2],
                }
            climates = {}
            if quality == "ultra" and not temporal:
                climates = {
                    "sol": ("clear", 13), "mojado": ("wet", 13),
                    "nublado": ("cloudy", 13), "atardecer": ("clear", 19.5),
                    "noche_cruce": ("clear", 21),
                }
                views.update({key: [-80, 179, 1.55, -90, 191, 2.8] for key in climates})
            for name, eye in views.items():
                if name == "frente_pbr":
                    assert page.evaluate("""() => {
                        const m=window.__scene.getObjectByName('PBR fronts');
                        return !!(m?.geometry.attributes._sky.itemSize===4 &&
                                  m.userData.panelLayers.includes('glass') && m.geometry.drawRange.count>0);
                    }""")
                if name == "fresno":
                    assert page.evaluate("""() => {
                        const m=window.__scene.getObjectByName('tree-trunks').material;
                        return !!(m.map && m.normalMap && m.roughnessMap && m.aoMap);
                    }""")
                if name == "omnibus":
                    start = page.evaluate("window.__scene.getObjectByName('urban-bus').position.x")
                if name == "salida":
                    page.evaluate("app.sim(9)")
                    assert page.evaluate("window.__scene.getObjectByName('urban-bus').position.x") < start - 3
                if name == "cesped":
                    page.evaluate("eye => app.eye(...eye)", eye)
                    assert page.evaluate("window.__scene.getObjectByName('verge-grass').count > 0")
                if name == "noche":
                    assert page.evaluate("""() => {
                        const shops=window.__scene.getObjectByName('Solano shop glazing');
                        return shops.userData.shopOpenings.length === shops.geometry.index.count/6;
                    }""")
                    page.evaluate("app.hour(21)")
                if name == "conduccion":
                    info = page.evaluate("""args => {
                        app.drive(...args);
                        const wheels = window.__scene.getObjectByName('player-wheels');
                        if (!wheels || wheels.count !== 4 || !wheels.parent.visible ||
                            !wheels.instanceMatrix.array.every(Number.isFinite))
                            throw Error('Invalid player wheel transforms');
                        return app.info();
                    }""", eye)
                elif name in climates:
                    weather, hour = climates[name]
                    # One render per condition, with a fixed pose after the first.
                    if name == "sol":
                        page.evaluate("eye => app.eye(...eye)", eye)
                    page.evaluate("([m,h])=>{app.weather(m,h);app.render()}", [weather, hour])
                    info = page.evaluate("app.info()")
                    width, drainage, reflection = page.evaluate("app.surface()")
                    assert (width, drainage) == (4096, 2048)
                    assert (reflection > 0) == (weather == "wet")
                else:
                    info = page.evaluate(
                        "eye => {app.eye(...eye);app.render();return app.info()}", eye
                    )
                if quality == "ultra" and info["calls"] <= 1:
                    errors.append(f"{name} missing scene counters")
                path = out / f"{name}.png"
                page.screenshot(path=path)
                if max(ImageStat.Stat(Image.open(path)).stddev) < 2:
                    errors.append(f"{name} blank")
                if name in climates and name != "sol":
                    diff = ImageChops.difference(Image.open(out / "sol.png").convert("RGB"),
                                                Image.open(path).convert("RGB"))
                    if max(ImageStat.Stat(diff).mean) < 3:
                        errors.append(f"{name} unchanged from clear noon")
                report["cameras"][name] = dict(eye=eye, **info)
                print(name, info, flush=True)
        finally:
            (out / "metrics.json").write_text(json.dumps(report, indent=2))
            print(errors, flush=True)
            browser.close()
    if errors:
        raise RuntimeError(errors)


def difference(a, b):
    diff = ImageChops.difference(a, b)
    r, g, blue = diff.split()
    maximum = ImageChops.lighter(ImageChops.lighter(r, g), blue)
    return dict(
        mae=sum(ImageStat.Stat(diff).mean) / 3, changed=sum(maximum.histogram()[13:])
    )


def compare(out):
    results = {}
    html = '<meta charset="utf-8"><title>Buceo</title><style>img{width:49%}</style>'
    for name in CAMERAS:
        paths = [f"{side}/{name}.png" for side in ("base", "head")]
        results[name] = difference(*(Image.open(out / p).convert("RGB") for p in paths))
        html += f'<h2>{name} · base / PR · {results[name]["changed"]} píxeles con diferencia mayor a 12</h2>'
        html += "".join(f'<img src="{p}">' for p in paths)
    (out / "index.html").write_text(html)
    (out / "diff.json").write_text(json.dumps(results, indent=2))
    print(results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--public", type=Path)
    parser.add_argument("--quality", choices=["medium", "ultra"], default="medium")
    parser.add_argument("--temporal", action="store_true")
    args = parser.parse_args()
    if args.temporal and (not args.public or args.quality != "ultra"):
        parser.error("--temporal requires --public and --quality ultra")
    if args.public:
        capture(args.public, args.output, args.quality, args.temporal)
    else:
        compare(args.output)
