"""Load real optional GLBs in Babylon with a local KTX2 worker and compare frames."""

import base64
import io
import json
import logging
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

from .encode import DOCS, HERE, ROOT
from .pack import stage

REPO = ROOT.parents[2]
WEB = REPO / "web/node_modules"
HOST = "http://rivera.test/"
SHOTS = {
    "garages": {"gate": [0, 3, 36], "street": [0, 14, 41, 1.6, 0, 1.32]},
    "apartments": {
        "drive": [-6.85, 0, 14, -1.03, 1.32, 4.2, 0.87],
        "brick": [-6.85, 0, 5, 0.32, 1.6, 2.2, 0.89],
    },
    "stops": {
        "stop": [0, 2.6, 5.85, -0.72, 1.43, 1.46, 0.81],
        "bench": [0, 2.35, 1.95, 0.22, 1.16, 0.73],
    },
}


def bundle(*args):
    return subprocess.check_output(
        [WEB / ".bin/esbuild", *args, "--bundle", "--minify"],
        env={**os.environ, "NODE_PATH": str(WEB)},
    )


def render(browser, root, family, script, decoder, wasm, version):
    page = browser.new_page(viewport={"width": 1440, "height": 810})
    errors = []
    loaded = {}

    def serve(route):
        url = route.request.url
        path = url.removeprefix(HOST)
        group, _, name = path.rpartition("/")
        if not url.startswith(HOST):
            errors.append(url)
            route.abort()
        elif not path:
            route.fulfill(
                content_type="text/html",
                body='<body style="margin:0"><canvas width="1440" height="810"></canvas><script src="app.js"></script>',
            )
        elif path == "app.js":
            route.fulfill(content_type="application/javascript", body=script)
        elif group == "codec":
            data = decoder if name == "decoder.js" else (wasm / name).read_bytes()
            loaded[path] = len(data)
            route.fulfill(
                content_type="application/wasm"
                if name.endswith(".wasm")
                else "application/javascript",
                body=data,
            )
        elif name.endswith((".png", ".glb", ".ktx2")):
            asset = (
                REPO / "art/characters"
                if group == "characters"
                else root / (group or family)
            ) / name
            loaded[path] = asset.stat().st_size
            if name.endswith(".ktx2"):
                route.fulfill(path=asset, content_type="image/ktx2")
            else:
                route.fulfill(path=asset)
        else:
            route.abort()

    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on(
        "console",
        lambda msg: (
            logging.getLogger(__name__).warning(msg.text[:250])
            if msg.type in ("error", "warning")
            else None
        ),
    )
    page.route("**/*", serve)
    page.goto(HOST)
    data = page.evaluate(
        "async()=>Promise.race([prepare(0),new Promise((_,reject)=>setTimeout(()=>reject('timeout'),90000))])"
    )
    formats = page.evaluate("formats()")
    if version == "mixed":
        assert formats and all(f[2] for f in formats), formats
        for path in loaded:
            if path.endswith(".ktx2"):
                assert path[:-5] + ".png" not in loaded, path
    else:
        assert not formats
    logging.getLogger(__name__).info("%s %s %s", version, family, formats[:3])
    frames = {}
    for label, params in SHOTS[family].items():
        raw = page.evaluate(
            "args=>{shoot(...args);return document.querySelector('canvas').toDataURL()}",
            params,
        )
        img = Image.open(io.BytesIO(base64.b64decode(raw.split(",")[1]))).convert("RGB")
        frames[label] = np.asarray(img, dtype=np.float32)
        img.save(DOCS / f"{label}-{version}.jpg", quality=94)
    if errors:
        raise RuntimeError(errors)
    page.close()
    return frames, {
        "triangles": data["triangles"],
        "draws": data["draws"],
        "formats": formats,
        "files": loaded,
    }


def main():
    logging.basicConfig(level=logging.INFO)
    codec = Path(sys.argv[1]).resolve() / "@babylonjs/ktx2decoder"
    decoder = bundle(codec / "index.js", "--global-name=KTX2DECODER")
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        folder = Path(tmp)
        stage(folder)
        browser = pw.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        result = {"browser": browser.version}
        for family in SHOTS:
            script = subprocess.check_output(
                [WEB / ".bin/esbuild", "--bundle", "--minify"],
                input=f'import "{HERE}/local.js"; import "{ROOT}/{family}/viewer.js";'.encode(),
                env={**os.environ, "NODE_PATH": str(WEB)},
            )
            before, ref = render(
                browser, ROOT, family, script, decoder, codec / "wasm", "png"
            )
            after, trial = render(
                browser, folder, family, script, decoder, codec / "wasm", "mixed"
            )
            assert (ref["triangles"], ref["draws"]) == (
                trial["triangles"],
                trial["draws"],
            )
            errors = {
                key: round(float(np.sqrt(np.mean((frame - after[key]) ** 2))), 3)
                for key, frame in before.items()
            }
            result[family] = {"png": ref, "mixed": trial, "frame_rmse": errors}
            logging.getLogger(__name__).info("RGB RMSE %s", errors)
        browser.close()
        (DOCS / "scenes.json").write_text(
            json.dumps(result, indent=2, sort_keys=True) + "\n"
        )


if __name__ == "__main__":
    main()
