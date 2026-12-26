"""Bake the peak road scans with the production Canvas repair, outside the game."""

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from .encode import HERE, ROOT
from .select_maps import quality

WEB = ROOT.parents[2] / "web"
SCANS = {
    "normal": "asphalt_02_nor_gl_4k.jpg",
    "color": "asphalt_02_diff_4k.jpg",
}


def bake(folder):
    # Use the exact same helpers as roadScan's 4096 branch, without importing the renderer.
    js = (WEB / "src/babylon/ground.js").read_text()
    helpers = js[js.index("function layer(") : js.index("function upload(")]
    helpers += js[js.index("function repair(") : js.index("export function aggregate(")]
    folder.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/chromium")
        page = browser.new_page()
        page.route(
            "**/*",
            lambda route: route.fulfill(body="<html></html>", content_type="text/html"),
        )
        page.goto("http://localhost/")
        page.add_script_tag(content=helpers)
        for role, name in SCANS.items():
            path = WEB / "public/textures/peak" / name
            page.route(
                "**/" + name,
                lambda route, request, path=path: route.fulfill(
                    path=path, content_type="image/jpeg"
                ),
            )
            with page.expect_download(timeout=90000) as event:
                page.evaluate(
                    """async name => {
                    const img = new Image();
                    img.src = name;
                    await img.decode();
                    if (img.width !== 4096 || img.height !== 4096) throw Error(name);
                    const canvas = repair(img);
                    const blob = await new Promise(resolve => canvas.toBlob(resolve));
                    const a = document.createElement('a');
                    a.download = 'scan.png';
                    a.href = URL.createObjectURL(blob);
                    a.click();
                }""",
                    name,
                )
            event.value.save_as(folder / (role + ".png"))
        browser.close()


def encode(folder):
    for role, options in {
        "color": "-no_multithreading -mip_srgb -q 200 -comp_level 1",
        "normal": "-linear -mip_linear -normal_map -mip_renorm -uastc -uastc_level 1 -ktx2_zstandard_level 12",
    }.items():
        subprocess.run(
            [
                os.getenv("BASISU", "basisu"),
                "-ktx2",
                "-mipmap",
                *options.split(),
                "-output_file",
                role + ".ktx2",
                role + ".png",
            ],
            cwd=folder,
            check=True,
            stdout=sys.stderr,
        )


def measure(folder, modules):
    result = {}
    with tempfile.TemporaryDirectory() as tmp:
        scratch = Path(tmp)
        shutil.copyfile(
            modules / "@babylonjs/ktx2decoder/wasm/msc_basis_transcoder.js",
            scratch / "msc.cjs",
        )
        files = [folder / (role + ".ktx2") for role in SCANS]
        subprocess.run(
            ["node", HERE / "decode.mjs", modules.resolve(), scratch, *files],
            check=True,
        )
        rows = json.loads((scratch / "report.json").read_text())
        for i, (role, row) in enumerate(zip(SCANS, rows, strict=True)):
            if row["levels"] != 13 or row["srgb"] != (role == "color") or row["alpha"]:
                raise ValueError(role)
            metrics, passed = quality(folder / (role + ".png"), scratch / f"{i}.rgba")
            result[role] = {
                "jpeg": (WEB / "public/textures/peak" / SCANS[role]).stat().st_size,
                "ktx2": files[i].stat().st_size,
                **metrics,
                "quality_pass": passed,
                **row,
            }
    return result


def main():
    folder = Path(sys.argv[1]).resolve()
    if folder.is_relative_to(WEB.parent) or (folder.exists() and any(folder.iterdir())):
        raise ValueError("Use an empty directory outside the repository")
    bake(folder)
    encode(folder)
    print(json.dumps(measure(folder, Path(sys.argv[2])), indent=2))


if __name__ == "__main__":
    main()
