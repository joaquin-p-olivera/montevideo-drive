"""Load the unmodified GLBs in Chromium with the game's Babylon.js. No game files served."""
import os
import subprocess
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright


def check(root):
    web = Path(__file__).resolve().parents[2] / "web"
    bundle = subprocess.check_output(
        ["node_modules/.bin/esbuild", "--bundle", "--format=esm", "--target=es2022"],
        input=b'import "@babylonjs/loaders/glTF/index.js"; export * from "@babylonjs/core";',
        cwd=web,
    )
    page_html = "<!doctype html>"
    def serve(route):
        url = route.request.url
        if url == "http://lab.local/":
            return route.fulfill(content_type="text/html",body=page_html)
        if not url.startswith("http://lab.local/"):
            return route.abort()
        path = url[len("http://lab.local/"):]
        if path == "engine.js":
            return route.fulfill(content_type="text/javascript", body=bundle)
        folder, name = root, path
        file = (folder/name).resolve()
        if not file.is_relative_to(folder.resolve()) or not file.is_file():
            return route.abort()
        route.fulfill(path=file, content_type="text/javascript" if name.endswith(".js") else "application/octet-stream")

    with sync_playwright() as api:
        browser = api.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"),
            args=["--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"])
        page = browser.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
        page.route("**/*", serve)
        page.goto("http://lab.local/")
        stats = page.evaluate(Path(__file__).with_suffix(".js").read_text())
        browser.close()
        if errors:
            raise RuntimeError(errors)
        print("Babylon.js", stats)


if __name__ == "__main__":
    check(Path(sys.argv[1]))
