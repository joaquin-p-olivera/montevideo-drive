"""Stress all eight index swaps in one frame on the same software renderer."""

import json
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[3] / "docs/art/characters/crowd/switches.json"
BENCH = """()=>{
const gl=document.querySelector('canvas').getContext('webgl2')
const pixel=new Uint8Array(4)
const rows=[]
// Freeze pose, distance and zoom. Compare identical destination levels.
for(let i=0;i<24;i++){
  const order=i%2?[1,0,1,2]:[1,2,1,0]
  for(const level of order){
    for(const changed of [true,false]){
      const begin=performance.now()
      const {triangles,draws}=sample(.95,15,-1,level)
      const submit=performance.now()-begin
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      const wall=performance.now()-begin
      if(i>=4)rows.push({level,changed,triangles,draws,submit,wall})
    }
  }
}
return rows
}"""


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        page = browser.new_page(viewport={"width": 640, "height": 288})
        page.goto("http://127.0.0.1:8790/crowd/?fixed")
        page.wait_for_function("!!window.sample", timeout=90000)
        rows = page.evaluate(BENCH)
        browser.close()
    result = []
    for level in range(3):
        for changed in [False, True]:
            samples = [
                row
                for row in rows
                if row["level"] == level and row["changed"] == changed
            ]
            assert all(
                r["draws"] == 29 and r["triangles"] == [66582, 27779, 7733][level]
                for r in samples
            )
            summary = {"lod": level, "switch": changed, "frames": len(samples)}
            for field in ("submit", "wall"):
                times = sorted(r[field] for r in samples)
                n = len(times)
                summary[field + "_ms"] = [
                    round(v, 2)
                    for v in [
                        (times[n // 2 - 1] + times[n // 2]) / 2,
                        times[n * 95 // 100 - 1],
                        times[-1],
                    ]
                ]
            result.append(summary)
    OUT.write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    main()
