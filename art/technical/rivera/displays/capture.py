"""Render the mixed delivery files with the existing isolated Babylon shop rig."""

import base64
import json
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from ..ktx2.capture import HERE, HOST, bundle
from ..ktx2.subset import subset
from .displays import ROOT, SHOPS

DOCS = ROOT.parents[3] / "docs/art/technical/rivera/displays"


def poses(lod):
    if lod == 0:
        for i, shop in enumerate(SHOPS):
            yield shop, [(i - 2) * 5.4, 0, 3.65, 0.08, 1.56, 1.73, 1.02]
        yield "detail", [10.96, -0.55, 2.45, -0.38, 1.51, 1.38, 0.83]
        yield "approach", [-3, 0, 10, -0.78, 1.32, 1.61, 0.80]
    d = (3, 15, 40)[lod]
    yield f"front-{d}", [0, 0, d, 0, 1.46, 1.71, (1.16, 0.99, 0.55)[lod]]


def render(
    folder,
    modules,
    *,
    family="displays",
    shops=SHOPS,
    docs=DOCS,
    cameras=poses,
    viewer="interiors",
    draws=2,
    source=ROOT.parent,
):
    models = [f"{family}/{shop}-{lod}.glb" for shop in shops for lod in range(3)]
    stats = subset(source, folder, models)
    codec = modules / "@babylonjs/ktx2decoder"
    decoder = bundle(codec / "index.js", "--global-name=KTX2DECODER")
    script = bundle(
        ROOT.parent / viewer / "viewer.js", "--inject:" + str(HERE / "local.js")
    )

    def serve(route):
        path = route.request.url.removeprefix(HOST)
        if not path:
            return route.fulfill(
                content_type="text/html",
                body='<body style="margin:0"><canvas width="1600" height="900"></canvas><script>window.displayShops='
                + json.dumps(list(shops))
                + '</script><script src="app.js"></script>',
            )
        if path in ("app.js", "codec/decoder.js"):
            return route.fulfill(
                content_type="application/javascript",
                body=script if path == "app.js" else decoder,
            )
        if path.startswith("codec/"):
            return route.fulfill(
                path=codec / "wasm" / Path(path).name,
                content_type="application/wasm"
                if path.endswith(".wasm")
                else "application/javascript",
            )
        if path.endswith((".glb", ".png", ".ktx2")):
            base = (
                ROOT.parent / "sidewalks"
                if path.startswith("sidewalks/")
                else folder / family
            )
            return route.fulfill(path=base / Path(path).name)
        route.abort()

    docs.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        page = browser.new_page(viewport={"width": 1600, "height": 900})
        page.route("**/*", serve)
        page.goto(HOST)
        stats.update(browser=browser.version, renderer=page.evaluate("renderer"))
        for lod in range(3):
            result = page.evaluate("prepare", lod)
            assert result["kitDraws"] == result["measuredKit"] == draws * len(shops), (
                result
            )
            formats = page.evaluate("formats()")
            assert {t[0].split("/")[-1] for t in formats if t[2]} == {
                Path(k).name for k in stats["ktx2"]
            }, formats
            result["formats"] = formats
            stats[f"lod{lod}"] = result
            for name, args in cameras(lod):
                data = page.evaluate("args=>shoot(...args)", args)
                (docs / f"{name}.jpg").write_bytes(base64.b64decode(data.split(",")[1]))
        browser.close()
    (docs / "stats.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        render(Path(tmp), Path(sys.argv[1]).resolve())
