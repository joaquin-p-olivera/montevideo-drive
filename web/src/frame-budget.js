// All timings here use the animation clock, never the simulation's capped dt.
export class FrameMeter {
  constructor() {
    this.samples=[];
    this.reset();
  }

  reset() {
    this.samples.length=0;
    this.seconds=0;
    this.latest=null;
  }

  sample(dt) {
    if (!(dt>0) || !Number.isFinite(dt)) return null;
    this.samples.push(dt);
    this.seconds+=dt;
    if (this.seconds<.5) return null;
    const n=this.samples.length;
    this.samples.sort((a,b)=>a-b);
    this.latest={
      fps:n/this.seconds,
      meanMs:1000*this.seconds/n,
      p95Ms:1000*this.samples[Math.ceil(.95*n)-1],
      frames:n,
    };
    this.samples.length=0;
    this.seconds=0;
    return this.latest;
  }
}

// A high-DPI display can quadruple the initial render and post-process targets.
// Start near 1080p on large screens. The controller can still reach native 2x.
export function initialScale(max,width,height) {
  return Math.min(max,Math.max(.55,Math.sqrt(1920*1080/Math.max(1,width*height))));
}

export class DynamicResolution {
  constructor(renderer, composer, max, ultra) {
    this.renderer=renderer;
    this.composer=composer;
    this.max=max;
    this.ultra=ultra;
    this.reset();
  }

  reset() {
    this.acc=0;
    this.n=0;
    this.fastWindows=0;
  }

  update(dt) {
    if (!(dt>0) || !Number.isFinite(dt)) return false;
    this.acc+=dt;
    this.n++;
    if (this.acc<(this.ultra ? 1 : 2)) return false;
    const fps=this.n/this.acc;
    this.acc=this.n=0;
    const scale=this.renderer.getPixelRatio();
    let next=scale;
    if (this.ultra) {
      // Avoid reallocating every second on the strength of a single stall.
      this.fastWindows=fps>53 ? this.fastWindows+1 : 0;
      if (fps<30) next=Math.max(.55,scale*Math.max(.75,Math.sqrt(fps/36)));
      else if (this.fastWindows>=3) {
        next=Math.min(this.max,scale+.05);
        this.fastWindows=0;
      }
    } else if (fps<26) next=Math.max(.55,scale-.1);
    else if (fps>48) next=Math.min(this.max,scale+.05);
    if (Math.abs(next-scale)<.001) return false;
    // Both setPixelRatio methods already resize their render targets.
    this.renderer.setPixelRatio(next);
    this.composer.setPixelRatio(next);
    return true;
  }
}
