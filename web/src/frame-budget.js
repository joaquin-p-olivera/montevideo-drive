// All timings here use the animation clock, never the simulation's capped dt.
export class FrameMeter {
  constructor() {
    this.samples = [];
    this.reset();
  }

  reset() {
    this.samples.length = 0;
    this.seconds = 0;
    this.latest = null;
  }

  sample(dt) {
    if (!(dt > 0) || !Number.isFinite(dt)) return null;
    this.samples.push(dt);
    this.seconds += dt;
    if (this.seconds < 0.5) return null;
    const n = this.samples.length;
    this.samples.sort((a, b) => a - b);
    this.latest = {
      fps: n / this.seconds,
      meanMs: (1000 * this.seconds) / n,
      p95Ms: 1000 * this.samples[Math.ceil(0.95 * n) - 1],
      frames: n,
    };
    this.samples.length = 0;
    this.seconds = 0;
    return this.latest;
  }
}

// A high-DPI display can quadruple the initial render and post-process targets.
// Start near 1080p on large screens.
export function initialScale(max, width, height) {
  return Math.min(max, Math.max(0.55, Math.sqrt((1920 * 1080) / Math.max(1, width * height))));
}

export class DynamicResolution {
  constructor(renderer, composer, max, ultra) {
    this.renderer = renderer;
    this.composer = composer;
    this.max = max;
    this.ultra = ultra;
    this.reset();
  }

  reset() {
    this.acc = 0;
    this.n = 0;
    this.fastWindows = 0;
    this.steadyWindows = 0;
    this.slowest = 0;
    this.pressure = false;
    this.missed = false;
    this.probeWindows = 0;
    this.cooldown = 0;
    this.gpuCount = this.gpuSum = this.gpuPeak = 0;
    this.gpuAge = Infinity;
    this.hotWindows = 0;
    this.recoveryFloor = null;
  }

  // gpuMs is the total cost of one newly completed GPU frame, including
  // reflections. Never repeat a previous timer result on unsampled frames.
  update(dt, fpsLimit = 0, gpuMs = null) {
    if (!(dt > 0) || !Number.isFinite(dt)) return false;
    const eco = fpsLimit === 30;
    if (eco && this.ultra) {
      this.gpuAge += dt;
      if (Number.isFinite(gpuMs) && gpuMs > 0) {
        this.gpuCount++;
        this.gpuSum += gpuMs;
        this.gpuPeak = Math.max(this.gpuPeak, gpuMs);
        this.gpuAge = 0;
      }
    }
    const trim = this.ultra || fpsLimit > 0;
    if (trim) {
      // A one-off shader or reflection stall is not sustained GPU load.
      // Limit its share of the control window so even a multi-second pause
      // leaves at least four samples. FrameMeter still gets the raw dt.
      dt = Math.min(dt, 0.25);
      this.slowest = Math.max(this.slowest, dt);
    }
    this.acc += dt;
    this.n++;
    if (this.acc < (this.ultra ? 1 : 2) - 1e-9) return false;
    // Ignore the worst interval only when deciding to cut. Keep the
    // untrimmed rate and the existing stall veto for upward probes.
    const stalled = this.slowest > 0.05;
    // 75 Hz screens alternate 26.7/40 ms at the cap. A missed refresh
    // at 60 Hz takes 50 ms, even if the following frame catches up.
    const evenPacing = this.slowest < 0.045;
    const fps = this.n / this.acc;
    const sustained = trim ? (this.n - 1) / (this.acc - this.slowest) : fps;
    this.acc = this.n = this.slowest = 0;
    const scale = this.renderer.getPixelRatio();
    let next = scale;
    if (this.ultra) {
      // At a steady 40 FPS, waiting for 53 FPS strands the image at 0.55x.
      // Below CSS resolution try a smaller step. Even at the floor, a
      // pixel-bound 39 FPS would project to 35 FPS at 0.58x.
      const smooth = !eco && !stalled && !this.cooldown;
      this.fastWindows = smooth && fps > 53 ? this.fastWindows + 1 : 0;
      // At 30 FPS, smooth pacing alone says nothing about spare GPU time.
      // Budget 20 of the 33.3 ms for the projected pixel cost. Require
      // six fresh, quiet windows and keep the extra work below 0.70x CSS.
      const step = 0.025;
      const candidate = Math.min(this.max, 0.7, scale + step);
      const measured = eco && this.gpuCount >= 3 && this.gpuAge <= 0.35;
      const cost = measured ? this.gpuSum / this.gpuCount : Infinity;
      const spare =
        measured &&
        !this.cooldown &&
        !this.pressure &&
        evenPacing &&
        fps >= 29.5 &&
        candidate - scale >= 0.001 &&
        this.gpuPeak <= 26 &&
        cost * (candidate / scale) ** 2 <= 20;
      this.hotWindows = measured && cost >= 26 ? this.hotWindows + 1 : 0;
      this.gpuSum = this.gpuPeak = this.gpuCount = 0;
      const steady = eco ? spare : smooth && fps >= 39 && scale < 1;
      this.steadyWindows = steady ? this.steadyWindows + 1 : 0;
      if (this.cooldown) this.cooldown--;
      // Two refreshes on a 59.94 Hz display give 29.97 FPS. Give Eco
      // another frame of scheduling tolerance. For smaller misses let
      // cheaper passes help for one window before reducing sharpness.
      const urgent = sustained < 28.5;
      const slow = urgent || (!eco && sustained < 29.5);
      if (slow) {
        this.pressure = true;
        if (urgent || this.missed) {
          const target = urgent && !eco ? 36 : 32;
          next = Math.max(0.55, scale * Math.max(0.75, Math.sqrt(sustained / target)));
        }
        // If the last increase promptly lost the frame budget, wait
        // before allocating larger targets again. Never delay a cut.
        if (this.probeWindows) this.cooldown = 12;
        this.probeWindows = 0;
      } else if (eco && this.hotWindows >= 2 && this.recoveryFloor !== null) {
        // Preserve thermal headroom even when the refresh cap hides load.
        // Only give back pixels added by this controller.
        next = Math.max(this.recoveryFloor, scale - step);
        this.cooldown = 12;
        this.hotWindows = 0;
      } else if (this.fastWindows >= 3) {
        next = Math.min(this.max, scale + 0.05);
      } else if (this.steadyWindows >= (!eco && scale <= 0.55 ? 3 : 6)) {
        next = eco ? candidate : Math.min(this.max, 1, scale + 0.03);
      }
      this.missed = slow;
      // An Eco renderer cannot reach the ordinary 36 FPS release threshold.
      if (!stalled && fps >= (eco ? 29.5 : 36) - 1e-9) this.pressure = false;
      if (this.probeWindows) this.probeWindows--;
      if (this.recoveryFloor !== null && next <= this.recoveryFloor + 0.001) this.recoveryFloor = null;
      if (next - scale >= 0.001) {
        if (eco) this.recoveryFloor ??= scale;
        this.probeWindows = 3;
        this.fastWindows = this.steadyWindows = 0;
      }
    } else if (sustained < 26 - 1e-9) next = Math.max(0.55, scale - 0.1);
    else if (!eco && fps > 48) next = Math.min(this.max, scale + 0.05);
    if (Math.abs(next - scale) < 0.001) return false;
    // Both setPixelRatio methods already resize their render targets.
    this.renderer.setPixelRatio(next);
    this.composer.setPixelRatio(next);
    return true;
  }
}
