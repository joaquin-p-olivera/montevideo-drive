"""Matched desktop views for a local or baseline public build, including pedestrians."""
import argparse
import base64
import json
import math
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


DISTRICT = {
    "duna": eye(163, -35, 1.7, 148, -42, 1.4),
    "ladera": eye(40, -20, 1.65, 56, -42, 2),
    "borde": eye(72, -68, 1.6, 58, -78, 1.25),
    "parque": eye(4, -3, 1.5, 21, -21, 1.5),
    "plaza": eye(37, 4, 9, 10, -13, 1),
    "escalera": VIEWS["bajada"],
    "playa": eye(160, -88, 29, 145, -29, 1),
    "paseo": eye(127, -24, 1.65, 159, -5, 1.4),
    "auto": "app.drive(113,-25,3.68,0)",
    "cesped": eye(159, 16, 1.65, 158, 22, 1.1),
    "solano": VIEWS["dia"],
    "arbol": eye(-81.5,180,1.55,-80.44,187.66,5.3),
    "asfalto": eye(-79,178,1.35,-85,187,.28),
    "ladrillo": eye(*CAMERAS["verdi_ladrillo"]),
    "hierro": FRONTS["1320"],
    "agua": VIEWS["orilla"],
    "lluvia": VIEWS["w"],
    "noche": "app.hour(23.75);" + eye(-89,191,2,-85,210,2.3),
}


# Additional control views, excluded from the standard circuit so that
# the order of updates and reflection refreshes stays comparable.
def bearing(x, y, degrees):
    angle = math.radians(degrees)
    return eye(x, y, 1.7, round(x + 14*math.sin(angle), 2), round(y + 14*math.cos(angle), 2), 1.7)


def street_eye(s, t, target_s, target_t, focus=2.9, height=1.7):
    """Facade stations in the same local frame as solano.js."""
    def xy(a, b):
        return round(-33.72234-.59271852*a+.80540968*b, 2), round(116.12997+.80540968*a+.59271852*b, 2)
    return eye(*xy(s, t), height, *xy(target_s, target_t), focus)


# Rounded Mapillary positions in local east/north metres, looking along
# the recorded bearing. Camera height and pitch are approximate.
STREET_VIEWS = {
    "1731861561129291": bearing(-150.26, 166.06, 62.64),
    "576355987089309": bearing(-152.82, 37.15, 61.98),
    "196799952275508": bearing(-141.94, 44.28, 73.49),
    "207886570974760": bearing(-90.37, 78.04, 45.52),
    "1573538766680854": bearing(-346.58, 349.21, 140.97),
    "1325693605357449": bearing(-282.01, 323.95, 53.42),
    "199167542425044": bearing(-375.49, 253.36, 49.86),
    "v975": eye(-78.64, 88.50, 1.88, -86.2, 96.6, 3.22),
    "v1318": eye(-137.70, 52.40, 1.88, -130.1, 45.6, 3.24),
    "v1323": eye(-200.91, 10.91, 1.88, -194.1, 4.0, 5.00),
    "e1109": eye(-125.13, 107.90, 1.88, -131.1, 102.5, 3.56),
    "e1303": eye(-63.16, 2.22, 1.88, -70.0, -4.1, 5.00),
    "e1175": eye(-225.00, 198.55, 1.88, -233.9, 190.4, 3.23),
    "r544": eye(-365.37, 265.66, 1.88, -374.4, 275.5, 3.37),
    "r537": eye(-249.65, 352.39, 1.88, -241.1, 344.3, 5.00),
    "r532": eye(-277.71, 331.27, 1.88, -267.4, 323.1, 1.67),
    "fresnos": eye(-114,83,2,-135,114,5),
    "oeste_mojado": "app.weather('wet',16);" + eye(-124,59,1.7,-148,42,2.5),
    "oeste_tarde": "app.weather('clear',18.6);" + eye(-305,304,1.9,-273,266,4),
    "oeste_noche": "app.weather('clear',22);" + eye(-124,59,1.7,-148,42,2.5),
    "126966783444360": bearing(60.6, 248.4, 123),
    "1811779449156316": bearing(83.9, 233.1, 127.5),
    "3910069385749487": bearing(230.9, 54.6, 334.1),
    "arr_calzada": bearing(84, 241, 121),
    "arr_fresnos": eye(74, 246.5, 2, 54, 264, 6),
    "arr_cordon": eye(89, 236.6, 1.55, 97, 230.6, .15),
    "arr_rivera": eye(67.88, 250.09, 2, 60, 238.5, 2.1),
    "arr_617": eye(76.6, 245.06, 1.75, 79, 257, 3.95),
    "arr_1099": eye(133, 195, 2, 123, 188, 3.7),
    "arr_792": eye(121.9, 209.65, 1.8, 132, 209, 2.5),
    "arr_790": eye(135, 192, 2, 145, 198, 2.6),
    "arr_1085": eye(141, 183.5, 2, 129, 181, 2.6),
    "arr_789": eye(142, 182, 1.7, 151, 191, 2.5),
    "arr_993": eye(181.9, 128.15, 2, 194, 133, 3.9),
    "arr_991": eye(191, 116, 1.7, 202, 123, 3.7),
    "arr_costa": eye(179, 132, 1.8, 204, 98, 2.2),
    "arr_humeda": "app.weather('wet',16);" + eye(131,197,1.7,145,183,2.3),
    "arr_ocaso": "app.weather('clear',18.7);" + eye(143,182,1.7,122,203,2.7),
    "arr_noche": "app.weather('clear',22);" + eye(131,197,2,146,184,3),

    "1666864650168513": bearing(22, 44, 50),
    "515934716482628": bearing(-5, 135, 46),
    "323513539132215": bearing(13, 149, 47),
    "512257276581529": bearing(43, 171, 48),
    "330017131977278": bearing(65, 188, 46),
    "v_solano": street_eye(-1, 9, 0, 44),
    "v_oeste": street_eye(.4, 31, -11, 49),
    "v_ladrillo": street_eye(-1, 52, 14, 62),
    "v_jardin": street_eye(1, 68, -10, 71),
    "v_cruce": street_eye(0, 87, 9, 103),
    "v_este": street_eye(2, 112, -11, 125),
    "v_retorno": street_eye(1, 164, -1, 132),
    "m_oeste": street_eye(-82, 6, -94, 26, 4.5),
    "m_torre": street_eye(-82, 40, -98, 30, 5.8),
    "m_acceso": eye(98, 115, 2.4, 93.93, 116.71, .45),
    "m_porton": street_eye(-84, 90, -69, 102, 3.1),
    "m_norte": street_eye(-84, 131, -72, 112),
    "m_sur": street_eye(-81, 89, -94, 101),
    "m_patio": street_eye(-81, 110, -97, 118),
    "m_fin": street_eye(-82, 157, -90, 171),
    "m_retorno": street_eye(-82, 145, -83, 116),
    "costa_ladera": eye(145, -28, 3, 115, -116, 9),
    "costa_arena": eye(95, -55, 1.8, 107, -76, 2),
    "costa_agua": eye(109, -81, 6, 140, -138, 3),
    "costa_borde": eye(142, -123, 2.2, 165, -120, .3),
    "costa_pasto": eye(158, -41, 2, 148, -51, .3),
    "v_lluvia": "app.weather('wet',17);" + street_eye(0, 79, 7, 108),
    "m_tarde": "app.weather('clear',18.5);" + street_eye(-82, 84, -90, 115),
    "v_noche": "app.weather('clear',22);" + street_eye(1, 81, -6, 111),
    "m_noche": "app.weather('clear',22);" + street_eye(-84, 102, -75, 135),
    "1577698860336738": bearing(197, 368, 61),
    "36371524495827848": bearing(253, 62, 246),
    "1683779086605903": bearing(237, 55, 250),
    "1754294055637967": bearing(208, 34, 246),
    "2251111972358992": bearing(227, 54, 242),
    "motos": eye(223,386,2.45,234,380,2.75),
    "motos_lado": eye(220,375,1.76,232,374,2.65),
    "enfrente": eye(224,386,2,223,401,3.55),
    "costa_obra": eye(223,49,1.85,202,59,5.2),
    "costa_balcones": eye(195,32,1.85,185,51,8.85),
    "isla": eye(225,42,1.48,200,26,1.32),
    # The raw 2251111972358992 pose coincides with a gate. Retain it for
    # GPS QA and check the same heading from the adjacent carriageway.
    "obra_calzada": bearing(230, 48, 242),
    "horizonte": eye(145,-28,3,115,-116,9),
    "tarde_costa": "app.weather('clear',18.5);" + eye(239,51,2,203,31,5),
    "1722182624999780": bearing(-106, 214, 320),
    "944217058411599": bearing(-97, 198, 156),
    "1379657237250733": bearing(207, 373, 69),
    "1576331924183466": bearing(69, -39, 238),
    "1660948282149690": bearing(123, -29, 56),
    "1691680989272659": bearing(149, 6, 243),
    "1101765722652883": bearing(-98, 201, 240),
}


ENTRANCES = {
    "seto": eye(-8.2,70.6,1.66,-10.39,68.74,1.35),
    "seto_frente": eye(-5.6,71.9,1.8,-10.38,68.74,2.2),
    "vidriera_mojada": "app.weather('wet',22);" + eye(-103,192,1.68,-95,182,2.55),
    "noche_seca": "app.weather('clear',23.75);app.hour(23.75);" + eye(-89,191,2,-85,210,2.3),
    "86": eye(-493.90, 439.07, 2.1, -485.56, 443.97, 1.68),
    "183": eye(-439.61, 443.89, 2.1, -433.75, 434.98, 3.01),
    "239": eye(-503.48, 393.31, 2.1, -508.52, 401.84, 1.73),
    "285": eye(7.55, 389.41, 2.1, 5.70, 396.38, 1.75),
    "340": eye(-276.37, 332.55, 2.1, -280.08, 340.23, 2.31),
    "348": eye(-343.93, 414.77, 2.1, -338.16, 405.76, 2.61),
    "479": eye(-94.55, 385.37, 2.1, -103.62, 382.39, 2.96),
    "685": eye(420.52, 226.25, 2.1, 423.84, 236.26, 3.05),
    "764": eye(-491.46, 226.54, 2.1, -481.15, 223.98, 2.46),
    "976": eye(-74.85, 93.44, 2.1, -77.21, 100.39, 4.05),
    "1073": eye(109.03, 118.15, 2.1, 105.54, 125.60, 1.17),
    "1307": eye(-76.78, 20.32, 2.1, -84.93, 17.80, 3.39),
}


def capture(root, out, district=False):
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
        page.on("console", lambda m: print(m.text[:900], flush=True) if m.type == "error" else None)
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("console", lambda m: errors.append(m.text) if "Using original Buceo walls" in m.text else None)
        page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 else None)
        page.on("requestfailed", lambda r: errors.append(f"{r.failure} {r.url}"))
        quality = os.getenv("PE_QUALITY", "ultra")
        options = "hour=12&vehicle=van" if district else "hour=13"
        season = os.getenv("PE_SEASON", "summer")
        page.goto(url + f"?season={season}&test=1&quality={quality}&traffic=0&people=48&{options}&weather=clear",
                  wait_until="commit")
        page.wait_for_function("window.appReady===true")
        page.wait_for_load_state("networkidle")
        assert page.locator("#quality").input_value() == quality
        if district:
            assert page.evaluate("document.documentElement.dataset.vehicle") == "van"
        print("Chromium", browser.version, quality, flush=True)
        for name, control in VIEWS.items():
            data, info = page.evaluate("()=>{" + control + """
                ;return [document.querySelector('#app canvas').toDataURL(),app.info()]}""")
            if name.endswith("_night") or name == "vidriera_mojada":
                assert float(page.locator("#time").input_value()) == 22, name
            if errors:
                raise RuntimeError(name, errors[:3])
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
    parser.add_argument("--district", action="store_true")
    args = parser.parse_args()
    if args.fronts and not args.district:
        VIEWS = FRONTS
    if args.district:
        names = os.getenv("PE_VIEWS", "").split() or DISTRICT
        poses = {**{k: eye(*v) for k,v in CAMERAS.items()}, **FRONTS, **DISTRICT,
                 **ENTRANCES, **STREET_VIEWS,
                 "altura": eye(-46, 114, 48, -101, 216, 6),
                 "cordon": VIEWS["cordon"], "palmas": VIEWS["palmas"]}
        for key in ("ladrillo", "galeria", "tata", "986"):
            poses[key + "_wet"] = "app.weather('wet',12);" + poses[key]
        # High quality ignores weather controls, including their hour.
        night = "app.weather('clear',22);" if os.getenv("PE_QUALITY", "ultra") == "ultra" else "app.hour(22);"
        for key in ("motos", "locales", "porton_verdi", "tata", "944217058411599", "vehiculo", "dobles"):
            poses[key + "_night"] = night + poses[key]
        VIEWS = {name: poses[name] for name in names}
    capture(args.public, args.out, args.district)
