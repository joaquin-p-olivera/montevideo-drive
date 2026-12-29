"""Count local Solano response bodies, including decoder workers, on a cold page."""

import json
import logging
import os
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from .audit import ROOT

WEB = ROOT.parents[2] / "web"
sys.path.insert(0, str(WEB / "tools"))
from visual import serve

LOG = logging.getLogger(__name__)
PREFIXES = ("/babylon/solano-ktx2/", "/models/buceo/solano/")
CAMERAS = {
    "street": [-54.9, 146.9, 18.3, -68.46, 139.44, 22.0],
    "cafe": [-80.08, 188.05, 16.9, -74.88, 191.04, 17.2],
}


# Cameras in survey coordinates, facing the three user-confirmed stops.
STOPS = {
    "timber": [-76.8, 215.3, 15.5, -81.99, 219.28, 14.94],
    "metal": [-118.6, 225.2, 15.45, -124.98, 223.54, 14.9],
    "pole": [-125.3, 181.1, 17.9, -124.89, 176.66, 17.66],
}


CURBS = {
    "rambla": [70, -31, 13.8, 65.6, -16.25, 9.4],
    "fachada": [155, 170, 10.25, 146.67, 168.26, 8.1],
    "vereda": [64, -18, 11.1, 69.54, -13.04, 10.1],
}


def capture(out, mode):
    curbs = mode in ("curb-before", "curb-after")
    stops = mode in ("before", "after")
    play = mode == "play"
    mixed = mode != "png"
    out.mkdir(exist_ok=True, parents=True)
    with serve(WEB / "public") as host, sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"),
            args=[
                "--enable-unsafe-webgpu",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--enable-features=Vulkan",
                "--use-vulkan=swiftshader",
            ],
        )
        page = browser.new_page(viewport={"width": 480, "height": 270})
        page.set_default_timeout(600000)
        errors = []
        responses = []

        def response(r):
            path = urlsplit(r.url).path
            if r.status >= 400:
                errors.append(path)
            if path.startswith(PREFIXES):
                LOG.info("%s %s", r.status, path)
                responses.append(r)

        page.context.on("response", response)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "console",
            lambda m: (
                LOG.warning(m.text[:350]) if m.type in ("error", "warning") else None
            ),
        )
        url = host + "play.html"
        if stops or curbs:
            url += "?test=1&renderer=webgpu&quality=ultra&vehicle=gt&weather=clear&hour=16&fps=30&exposure=fixed"
        elif not play:
            url += "?test=1&renderer=webgpu&quality=ultra&vehicle=gt&weather=clear&hour=16&fps=30&rivera=showcase&temporal=1&exposure=fixed&storefront=coffee&block=1"
        page.goto(url, wait_until="commit")
        if not play:
            page.wait_for_function("window.ready || window.failed")
        page.locator("#start").click()
        if errors or page.evaluate("!!window.failed"):
            raise RuntimeError(errors)
        if play:
            assert page.url == url, page.url
            page.screenshot(path=out / "play.jpg", quality=95)
        views = {}
        if not play:
            page.add_style_tag(content="body>*:not(#world){display:none!important}")
            page.set_viewport_size({"width": 1600, "height": 900})
            page.evaluate("window.dispatchEvent(new Event('resize'))")
            for name, pose in (CURBS if curbs else STOPS if stops else CAMERAS).items():
                state = page.evaluate("a=>study.view(a)", pose)
                assert (
                    state["webgpu"]
                    and not state["network"]["errors"]
                    and not state["network"]["pending"]
                )
                assert (state["width"], state["height"]) == (1600, 900)
                page.screenshot(path=out / f"{name}.jpg", quality=95)
                views[name] = {"pose": pose, "fitted": state.get("fitted")}
        files = {}
        counts = Counter()
        for r in responses:
            path = urlsplit(r.url).path
            assert path.startswith(PREFIXES[0 if mixed else 1]), path
            name = path.split(PREFIXES[0 if mixed else 1])[1]
            counts[name] += 1
            files[name] = int(r.headers["content-length"])
        if mixed:
            assert "codec/decoder.js" in files and any(
                f.endswith(".wasm") for f in files
            )
        assert not errors and files, errors
        assert (
            sum(f.endswith(".ktx2") for f in files)
            == (14 if curbs else {"before": 11, "after": 14, "play": 14, "mixed": 15, "png": 0}[mode])
        )
        assert all(f[:-5] + ".png" not in files for f in files if f.endswith(".ktx2"))
        report = {
            "chromium": browser.version,
            "responses": len(responses),
            "files": dict(sorted(files.items())),
            "counts": dict(sorted(counts.items())),
            "unique_bytes": sum(files.values()),
            "response_bytes": sum(files[f] * n for f, n in counts.items()),
            "views": views,
        }
        (out / "network.json").write_text(json.dumps(report, indent=2) + "\n")
        browser.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    capture(Path(sys.argv[1]), sys.argv[2])
