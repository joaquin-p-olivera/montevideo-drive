"""Check SMAA edge storage and daylight line filtering in WebGL2 without a build."""
import os
from pathlib import Path

from visual import serve, sync_playwright

CHECK = """async () => {
  const THREE = await import('three');
  const {SMAAPass} = await import('three/addons/postprocessing/SMAAPass.js');
  const {compactSMAA,daylightDetail} = await import('/src/compact-smaa.js');
  const renderer = new THREE.WebGLRenderer();
  const gl = renderer.getContext();
  const stock = compactSMAA(new SMAAPass(), false);
  const compact = compactSMAA(new SMAAPass(), true);
  const passes = [stock, compact];
  const night={value:0};
  const lines=[false,true].map(stableLines =>
    daylightDetail(compactSMAA(new SMAAPass(),true),night,{stableLines}));
  await Promise.all([...passes,...lines].flatMap(p => [p._areaTexture.image.decode(), p._searchTexture.image.decode()]));
  const out = new THREE.WebGLRenderTarget(1, 1, {depthBuffer:false});
  function renderPair(pair,w,h,pixels) {
    const texture = new THREE.DataTexture(pixels,w,h);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    out.setSize(w,h);
    const buffers = pair.map(pass => {
      pass.setSize(w,h);
      pass.render(renderer, out, {texture});
      const result = new Uint8Array(pixels.length);
      renderer.readRenderTargetPixels(out,0,0,w,h,result);
      if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL error');
      renderer.setRenderTarget(pass._edgesRT);
      const bits = [gl.RED_BITS,gl.GREEN_BITS,gl.BLUE_BITS,gl.ALPHA_BITS].map(p => gl.getParameter(p));
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw Error('Incomplete edge buffer');
      return {result,bits};
    });
    texture.dispose();
    return buffers;
  }
  const results = [];
  for (const [w,h] of [[880,430],[417,235],[640,360]]) {
    const pixels = new Uint8Array(w*h*4);
    // Diagonal kerbs, crossing lines, a fine fence, sky and dithered detail.
    let seed = 42;
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      const i=(y*w+x)*4;
      const v = y<h*.2 ? x/w : y<h*.6 ? ((x+Math.floor(y*.42))%35<19 ? .88:.11)
        : y<h*.8 ? ((x+y)%29<2 || (x-y+w)%35<3 ? 1:0) : (x%8<2 ? 0:.72);
      if (y < h * .1) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        pixels.set([seed & 127, (seed>>8) & 127, (seed>>16) & 127, 255], i);
      } else pixels.set([255*v,205*v,237*v,255], i);
    }
    const [a,b] = renderPair(passes,w,h,pixels);
    let changed=0, diff=0, max=0;
    for(let i=0;i<pixels.length;i++){
      if (pixels[i] !== a.result[i]) changed++;
      const delta=Math.abs(a.result[i]-b.result[i]);
      if (delta) diff++;
      max=Math.max(max,delta);
    }
    results.push({w,h,stock:a.bits,compact:b.bits,changed,diff,max});
  }
  // Shift monochrome patterns by one pixel. Measure contrast pulses, not
  // gameplay FPS. Broad edges, ramps and night should be bit-identical.
  renderer.setPixelRatio(.55);
  const w=880,h=430;
  const lineResults=[];
  for(const pattern of ['step','ramp','wire','paint','fence','night']) {
    night.value=Number(pattern==='night');
    const frames=[];
    for(let t=0;t<2;t++) {
      const pixels=new Uint8Array(w*h*4);
      for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
        const dx=(x+t)%13,dy=(y+t)%11;
        const v=pattern==='step' ? (dx<6 ? 222:32)
          : pattern==='ramp' ? Math.round(x/w*255)
          : pattern==='paint' ? (dx===0 ? 228:50)
          : pattern==='fence' ? ((x+t)%2 ? 182:49)
          : dy===0 ? 32:220;
        pixels.set([v,v,v,255],4*(y*w+x));
      }
      frames.push(renderPair(lines,w,h,pixels).map(p=>p.result));
    }
    const [[before,after],[nextBefore,nextAfter]]=frames;
    let original=0,filtered=0,changed=0;
    for(let i=0;i<before.length;i+=4) {
      original+=Math.abs(before[i]-nextBefore[i]);
      filtered+=Math.abs(after[i]-nextAfter[i]);
      if(before[i]!==after[i] || nextBefore[i]!==nextAfter[i]) changed++;
    }
    lineResults.push({pattern,original,filtered,changed});
  }
  renderer.setRenderTarget(null);
  out.dispose();
  for(const pass of [...passes,...lines]) pass.dispose();
  renderer.dispose();
  return {results,lineResults};
}"""

with serve(Path(__file__).resolve().parents[1]) as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"),
                                 args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    page = browser.new_page()
    errors = []
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.goto(url)
    page.set_content("""<script type="importmap">
      {"imports":{"three":"/node_modules/three/build/three.module.js",
                  "three/addons/":"/node_modules/three/examples/jsm/"}}
    </script>""")
    results = page.evaluate(CHECK)
    browser.close()
    print(results)
    assert not errors, errors
    for sample in results["results"]:
        assert sample["stock"] == [16,16,16,16]
        assert sample["compact"] == [8,8,0,0]
        assert sample["changed"] > 1000 and sample["diff"] == 0
    for sample in results["lineResults"]:
        if sample["pattern"] in ("step", "ramp", "night"):
            assert sample["changed"] == 0, sample
        else:
            assert .55 * sample["original"] < sample["filtered"] < .95 * sample["original"], sample
