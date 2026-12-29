"""Assemble the two captured GLBs at identical camera poses, after capture.py."""

import base64
from playwright.sync_api import sync_playwright
from capture import OUT


def comparison(page):
    tiles = []
    for shot in ("catalog", "profile"):
        for prefix, label in (
            ("before-", "Prado · anterior"),
            ("", "C-Elysée · actual"),
        ):
            source = OUT / f"{prefix}{shot}.jpg"
            src = base64.b64encode(source.read_bytes()).decode()
            tiles.append(
                f'<section><header>{label}</header><img src="data:image/jpeg;base64,{src}"></section>'
            )
    page.set_content(
        """<html lang="es"><style>
    body{margin:32px;background:#101c28;color:white;font:26px sans-serif}
    h1{font-size:42px;margin:0 0 10px}main{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:28px}
    img{display:block;width:100%}header{background:#25394a;padding:14px 22px;font-weight:bold;font-size:32px}
    section:nth-child(even) header{background:#146156}
    </style><h1>Montevideo Drive · Taxi 1057</h1>
    Capturas del visor Babylon · Misma cámara por fila · LOD 0
    <main>"""
        + "".join(tiles)
        + """</main>
    <p>Citroen C-elysee · Nieve5677 · Sketchfab · CC BY 4.0 · Adaptación de Montevideo Drive</p></html>"""
    )
    page.screenshot(path=OUT / "study.jpg", quality=95, full_page=True)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path="/usr/bin/chromium")
        comparison(browser.new_page(viewport={"width": 1600, "height": 800}))
        browser.close()
