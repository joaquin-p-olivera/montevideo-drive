"""Bundle the isolated viewer in memory and render the complete camera matrix."""

import base64
import json
import logging
import os
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

LOGGER = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parents[3] / "docs/art/technical/rivera/signals"


def decode(data):
    return base64.b64decode(data.split(",")[1])


def save(page, name):
    data = page.evaluate("document.querySelector('canvas').toDataURL('image/jpeg',.94)")
    (OUTPUT / f"{name}.jpg").write_bytes(decode(data))


def trials():
    for lod, distance in enumerate((3, 15, 40)):
        for shade in (False, True):
            for phase in ("Red", "Yellow", "Green"):
                light = "shade" if shade else "sun"
                yield (
                    f"{distance}-{light}-{phase.lower()}",
                    {
                        "variant": 0,
                        "lod": lod,
                        "distance": distance,
                        "phase": phase,
                        "shade": shade,
                    },
                )
    for variant in range(3):
        for lod in range(3):
            yield (
                f"finish-{variant}-{lod}",
                {
                    "variant": variant,
                    "lod": lod,
                    "distance": 3,
                    "phase": "Green",
                    "shade": False,
                    "angle": 35,
                    "detail": True,
                },
            )


def check_lenses(phase, samples):
    for name, (red, green, blue) in zip(
        ("Red", "Yellow", "Green"), samples, strict=True
    ):
        if name != phase:
            assert max(red, green, blue) < 45
        elif name == "Red":
            assert red > 150 and red > 2 * max(green, blue)
        elif name == "Yellow":
            assert red > 150 and green > 130 and blue < 90
        else:
            assert green > 150 and green > 2 * max(red, blue)


def main():
    logging.basicConfig(level=logging.INFO)
    modules = ROOT.parents[3] / "web/node_modules"
    bundle = subprocess.check_output(
        [modules / ".bin/esbuild", ROOT / "viewer.js", "--bundle", "--minify"],
        env={**os.environ, "NODE_PATH": str(modules)},
    )

    def serve(route):
        path = route.request.url.split("/")[-1]
        if not path:
            route.fulfill(
                content_type="text/html",
                body='<body style="margin:0"><canvas width="1920" height="1080"></canvas><script src="bundle.js"></script>',
            )
        elif path == "bundle.js":
            route.fulfill(content_type="application/javascript", body=bundle)
        elif path.endswith((".glb", ".png")):
            route.fulfill(path=ROOT / path)
        else:
            route.abort()

    stats = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        page = browser.new_page(viewport={"width": 1920, "height": 1080})
        page.route("**/*", serve)
        page.on("pageerror", lambda e: LOGGER.error(e))
        page.goto("http://rivera.test/")
        stats.update(browser=browser.version, renderer=page.evaluate("renderer"))
        page.evaluate("loadSignals()")
        for name, options in trials():
            result = page.evaluate("opts=>expose(opts)", options)
            LOGGER.info("%s %s", name, result)
            assert result["materials"] == result["draws"] == 4
            check_lenses(options["phase"], result["samples"])
            if not options.get("detail"):
                page.evaluate("opts=>addCell(opts.lod,opts.shade,opts.phase)", options)
            stats[name] = {**options, **result}
            if (
                not options.get("detail")
                or options["lod"] == 0
                or options["variant"] == 0
            ):
                save(page, name)
        (OUTPUT / "comparison.png").write_bytes(decode(page.evaluate("plateImage()")))
        browser.close()
    (OUTPUT / "stats.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    main()
