"""Repeat the PC daylight survey at controlled render scales."""
import argparse
import base64
import json
import logging
import os
from pathlib import Path

from PIL import Image, ImageStat
from visual import serve, sync_playwright

# Local east, north, height above ground; the drive pose uses heading in radians.
VIEWS = {
    "rivera": ("drive", [-112.98, 199.64, -1.02, 0]),
    "container": ("eye", [-112.6, 200.2, 1.45, -115.11, 198.73, .85]),
    "canopy": ("eye", [-80, 179, 1.65, -90, 191, 4.6]),
    "street": ("eye", [-130, 244, 1.7, -115, 225, 2.0]),
    "wall": ("eye", [-104, 191, 2.1, -124, 179, 3.1]),
    "cars": ("eye", [18, 50, 1.7, 4, 62, 1.8]),
    "photo": ("eye", [-118.095, 183.557, 1.7, -104.757, 187.815, 1.7]),
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path)
    parser.add_argument("--public", type=Path, default=Path("public"))
    parser.add_argument("--scale", type=float, default=1)
    parser.add_argument("--standard", action="store_true")
    parser.add_argument("--no-detail", action="store_true")
    parser.add_argument("--quality", choices=["ultra", "high"], default="ultra")
    parser.add_argument("--hour", type=float, default=12)
    parser.add_argument("--views", nargs="+", choices=VIEWS, default=list(VIEWS))
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with serve(args.public.resolve()) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        page = browser.new_page(screen={"width": 1920, "height": 1080},
            viewport={"width": 1280, "height": 660}, device_scale_factor=1)
        # Force the same renderer ratio on both builds, independent of OS rounding.
        page.add_init_script(f"Object.defineProperty(window, 'devicePixelRatio', {{value:{args.scale}}});")
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
        page.set_default_timeout(480000)
        page.add_init_script("""let seed=42;
            Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);""")
        query = (f"?test=1&quality={args.quality}&weather=clear&season=summer&vehicle=suv"
                 f"&traffic=0&people=0&fps=0&hour={args.hour}")
        if args.no_detail:
            query += "&detail=0"
        if not args.standard:
            query += "&riveraLab=all"
        page.goto(url + query, wait_until="commit")
        page.wait_for_function("window.appReady===true")
        page.wait_for_load_state("networkidle")
        assert page.input_value("#quality") == args.quality
        logging.info("Ready %s %s", browser.version, query)
        metrics = {}
        for name in args.views:
            method, pose = VIEWS[name]
            data, info, width, height = page.evaluate("""([method, pose])=>{
                app[method](...pose);
                const canvas=document.querySelector('#app canvas');
                return [canvas.toDataURL(),app.info(),canvas.width,canvas.height];
            }""", [method, pose])
            assert not errors, errors[:3]
            assert abs(width-1280*args.scale)<=1 and abs(height-660*args.scale)<=1, (width,height)
            path = args.out/(name+".png")
            path.write_bytes(base64.b64decode(data.split(",")[1]))
            gray = Image.open(path).convert("L")
            assert ImageStat.Stat(gray).stddev[0]>5
            metrics[name] = dict(pose=pose, hour=args.hour, lab=not args.standard,
                                 width=width, height=height, quality=args.quality,
                                 detail=not args.no_detail, **info)
            logging.info("%s %s", name, metrics[name])
        (args.out/"metrics.json").write_text(json.dumps(metrics, indent=2)+"\n")
        browser.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
