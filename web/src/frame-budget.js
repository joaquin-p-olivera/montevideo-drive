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
    this.steadyWindows=0;
    this.slowest=0;
    this.pressure=false;
    this.missed=false;
    this.probeWindows=0;
    this.cooldown=0;
  }

  update(dt, fpsLimit=0) {
    if (!(dt>0) || !Number.isFinite(dt)) return false;
    const eco=fpsLimit===30;
    const trim=this.ultra || fpsLimit>0;
    if (trim) {
      // A one-off shader or reflection stall is not sustained GPU load.
      // Limit its share of the control window so even a multi-second pause
      // leaves at least four samples. FrameMeter still gets the raw dt.
      dt=Math.min(dt,.25);
      this.slowest=Math.max(this.slowest,dt);
    }
    this.acc+=dt;
    this.n++;
    if (this.acc<(this.ultra ? 1 : 2)-1e-9) return false;
    // Ignore the worst interval only when deciding to cut. Keep the
    // untrimmed rate and the existing stall veto for upward probes.
    const stalled=this.slowest>.05;
    const fps=this.n/this.acc;
    const sustained=trim ? (this.n-1)/(this.acc-this.slowest) : fps;
    this.acc=this.n=this.slowest=0;
    const scale=this.renderer.getPixelRatio();
    let next=scale;
    if (this.ultra) {
      // At a steady 40 FPS, waiting for 53 FPS strands the image at 0.55x.
      // Below CSS resolution try a smaller step. Even at the floor, a
      // pixel-bound 39 FPS would project to 35 FPS at 0.58x.
      // Eco reserves spare time for idle GPU cycles, not larger buffers.
      const smooth=!eco && !stalled && !this.cooldown;
      this.fastWindows=smooth && fps>53 ? this.fastWindows+1 : 0;
      this.steadyWindows=smooth && fps>=39 && scale<1 ? this.steadyWindows+1 : 0;
      if (this.cooldown) this.cooldown--;
      // Two refreshes on a 59.94 Hz display give 29.97 FPS. Give Eco
      // another frame of scheduling tolerance. For smaller misses let
      // cheaper passes help for one window before reducing sharpness.
      const urgent=sustained<28.5;
      const slow=urgent || (!eco && sustained<29.5);
      if (slow) {
        this.pressure=true;
        if (urgent || this.missed) {
          const target=urgent && !eco ? 36 : 32;
          next=Math.max(.55,scale*Math.max(.75,Math.sqrt(sustained/target)));
        }
        // If the last increase promptly lost the frame budget, wait
        // before allocating larger targets again. Never delay a cut.
        if (this.probeWindows) this.cooldown=12;
        this.probeWindows=0;
      } else if (this.fastWindows>=3) {
        next=Math.min(this.max,scale+.05);
      } else if (this.steadyWindows >= (scale<=.55 ? 3 : 6)) {
        next=Math.min(this.max,1,scale+.03);
      }
      this.missed=slow;
      // An Eco renderer cannot reach the ordinary 36 FPS release threshold.
      if (!stalled && fps>=(eco ? 29.5 : 36)-1e-9) this.pressure=false;
      if (this.probeWindows) this.probeWindows--;
      if (next-scale>=.001) {
        this.probeWindows=3;
        this.fastWindows=this.steadyWindows=0;
      }
    } else if (sustained<26-1e-9) next=Math.max(.55,scale-.1);
    else if (!eco && fps>48) next=Math.min(this.max,scale+.05);
    if (Math.abs(next-scale)<.001) return false;
    // Both setPixelRatio methods already resize their render targets.
    this.renderer.setPixelRatio(next);
    this.composer.setPixelRatio(next);
    return true;
  }
}
