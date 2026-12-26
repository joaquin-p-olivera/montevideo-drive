"""Compare temporary cabin studies under identical perspective in serve.sh."""

import base64
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from playwright.sync_api import sync_playwright
from generate import ROOT, build
from capture import OUT

BASE = "2c91981"


def ratio(b):
    """Project our generator's tightly packed, translated GLB nodes as in viewer.js."""
    n = int.from_bytes(b[12:16], "little")
    d = json.loads(b[20 : 20 + n])

    def points(name):
        obj = next(obj for obj in d["nodes"] if obj["name"] == name)
        p = d["accessors"][
            d["meshes"][obj["mesh"]]["primitives"][0]["attributes"]["POSITION"]
        ]
        off = d["bufferViews"][p["bufferView"]]["byteOffset"]
        return (
            np.frombuffer(
                b, offset=28 + n + off, dtype="<f4", count=p["count"] * 3
            ).reshape(-1, 3)
            + obj["translation"]
        )

    def vertical(p):
        # Common focal length cancels in the ratio.
        x, y, z = p.T
        a = 0.624
        e = np.pi / 2 - 1.5562
        y = y - 0.74
        q = x * np.cos(a) - z * np.sin(a)
        return (y * np.cos(e) - q * np.sin(e)) / (9.3 - q * np.cos(e) - y * np.sin(e))

    g = points("Glass")
    center = g[(g[:, 0] > 0.17) & (abs(g[:, 2]) < 0.055) & (g[:, 1] > 0.9)]
    height = vertical(points("Paint")).max() - vertical(points("FrontLeft")).min()
    return 100 * np.ptp(vertical(center)) / height


def study(tmp, page):
    old = tmp / "previous.glb"
    old.write_bytes(
        subprocess.check_output(
            ["git", "show", f"{BASE}:art/vehicles/taxi-0.glb"], cwd=ROOT
        )
    )
    for key in ("A", "C"):
        streams = json.loads(
            subprocess.check_output(["node", ROOT / "coachwork.mjs", "0", key])
        )
        build(streams, True, 0).save(tmp / f"{key}.glb")
    tiles = []
    for name, path in [
        ("Anterior", old),
        ("A · Más vidrio", tmp / "A.glb"),
        ("B · Elegida", ROOT / "taxi-0.glb"),
        ("C · Menos vidrio", tmp / "C.glb"),
    ]:
        score = ratio(path.read_bytes())
        print(name, score, flush=True)
        if path.parent == ROOT and not 21 < score < 24:
            raise ValueError("Parabrisas fuera de la proporción de referencia")
        page.unroute_all()
        page.route(
            "**/taxi-0.glb",
            lambda route: route.fulfill(
                path=str(path), content_type="model/gltf-binary"
            ),
        )
        page.goto("http://127.0.0.1:8766/?capture&catalog&fit&d=9.3&angle=-.624&clay")
        page.wait_for_function("window.review?.frames>=4", timeout=120000)
        src = base64.b64encode(page.screenshot()).decode()
        label = f"{score:.1f}".replace(".", ",")
        tiles.append(
            f'<section><header>{name}<b>{label} %</b></header><img src="data:image/png;base64,{src}"></section>'
        )
    page.goto("about:blank")
    page.set_viewport_size({"width": 1600, "height": 800})
    page.set_content("""<style>
    body{margin:32px;background:#101c28;color:white;font:26px sans-serif}
    h1{font-size:42px;margin:0 0 10px}main{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:28px}
    img{display:block;width:100%}header{background:#25394a;padding:14px 22px;font-weight:bold;font-size:32px}
    b{float:right;color:#ffd26c}section:nth-child(3) header{background:#146156}
    </style><h1>Prado 1057 · Estudio de cabina</h1>
    Altura central del parabrisas respecto del auto sin cartel · Referencia estimada del C-Elysée ≈ 22 %
    <main>""" + "".join(tiles) + "</main>")
    page.screenshot(path=OUT / "study.jpg", quality=95, full_page=True)


if __name__ == "__main__":
    with TemporaryDirectory() as tmp, sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        study(Path(tmp), browser.new_page(viewport={"width": 960, "height": 640}))
        browser.close()
