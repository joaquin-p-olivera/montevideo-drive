"""Run from the web directory of Montevideo Drive after npm ci. Uses a temporary public directory."""

from pathlib import Path
import tempfile, subprocess, os, base64, json, argparse
from playwright.sync_api import sync_playwright
from PIL import Image
from visual import serve, difference

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("output", type=Path)
out = parser.parse_args().output
lab = Path(__file__).resolve().parent
out.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(dir=".") as tmp, sync_playwright() as pw:
    root = Path(tmp).resolve()
    for name in ["assets", "textures"]:
        (root / name).symlink_to(
            Path("public", name).resolve(), target_is_directory=True
        )
    with serve(root) as url:
        for mode in ["gl", "gl-patch", "gpu", "gpu-patch", "gpu-tsl"]:
            gpu = mode.startswith("gpu")
            engine = "three/webgpu" if gpu else "three"
            renderer = "WebGPURenderer" if gpu else "WebGLRenderer"
            material = (
                "MeshStandardNodeMaterial"
                if mode == "gpu-tsl"
                else "MeshStandardMaterial"
            )
            subprocess.run(
                [
                    "node_modules/.bin/esbuild",
                    str(lab / "lab.js"),
                    "--bundle",
                    "--define:import.meta.url=location.href",
                    "--minify",
                    "--alias:engine=" + engine,
                    "--define:PROBE=" + json.dumps(mode),
                    "--define:Target=T."
                    + ("RenderTarget" if gpu else "WebGLRenderTarget"),
                    "--define:Renderer=T." + renderer,
                    "--define:Material=T." + material,
                    "--outfile=" + str(root / "app.js"),
                ],
                check=True,
            )
            (root / "index.html").write_text(
                '<link rel="icon" href="data:,"><body><script src="app.js"></script>'
            )
            b = pw.chromium.launch(
                executable_path=os.getenv("CHROMIUM"),
                args=[
                    "--no-sandbox",
                    "--enable-unsafe-swiftshader",
                    "--enable-unsafe-webgpu",
                    "--use-angle=swiftshader",
                    "--use-webgpu-adapter=swiftshader",
                ],
            )
            try:
                p = b.new_page(viewport={"width": 640, "height": 360})
                errors = []
                p.on("pageerror", lambda e: errors.append(str(e)))
                p.on(
                    "console",
                    lambda m: errors.append(m.text) if m.type == "error" else None,
                )
                p.goto(url)
                p.wait_for_function("!!window.result", timeout=90000)
                stats = p.evaluate("result")
                print(mode, stats, errors, flush=True)
                assert not errors and stats.get("backend") == (
                    "WebGPU" if gpu else "WebGLRenderer"
                )
                data = base64.b64decode(
                    p.evaluate(
                        """()=>{let s="";for(let i=0;i<pix.length;i+=8192)s+=String.fromCharCode(...pix.subarray(i,i+8192));return btoa(s)}"""
                    )
                )
                im = Image.frombytes("RGBA", (640, 360), data).convert("RGB")
                if not gpu:
                    im = im.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
                assert stats["cars"] and stats["trees"]
                assert max(y - x for x, y in im.getextrema()) > 75
                im.save(out / (mode + ".png"))
                (out / (mode + ".json")).write_text(
                    json.dumps({**stats, "chromium": b.version})
                )
            finally:
                b.close()
results = {}
for a, b in [("gl", "gpu"), ("gl-patch", "gpu-patch"), ("gl-patch", "gpu-tsl")]:
    results[b] = difference(*[Image.open(out / (k + ".png")) for k in (a, b)])
(out / "diff.json").write_text(json.dumps(results, indent=2))
print(results)
if results["gpu-tsl"]["mae"] >= results["gpu-patch"]["mae"]:
    raise RuntimeError(
        "TSL did not improve parity. Review the shader hooks and captures."
    )
