import { tileAt } from '../world/grid.mjs';
import { LAYERS } from '../world/streaming.mjs';

const stopped = .5; // m/s, ignore idle physics jitter
const turn = Math.cos(20 * Math.PI / 180);

// Only adjust the forward horizon and update cadence. StreamManager owns
// spatial selection, limits, dependencies, cancellation and disposal.
export class CorridorPrefetch {
  constructor(manager) {
    this.manager = manager;
    const o = manager.options;
    this.seconds = o.lookAheadSeconds ?? 8;
    this.meters = o.maxLookAheadMeters ?? 300;
    // A typical sector has four core layers plus neighboring building GLBs.
    this.waves = Math.ceil((LAYERS.length + 2) / o.maxConcurrent);
    this.latency = 0;
    this.last = null;
  }

  // End-to-end latency of a successfully decoded layer. Respond quickly
  // to slow transfers but don't shorten the path on a single cache hit.
  observe(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return;
    const seconds = Math.min(ms / 1000, 5);
    this.latency = Math.max(seconds, .92 * this.latency + .08 * seconds);
  }

  update(east, north, velocity = [0, 0], nowMs = performance.now()) {
    const manager = this.manager;
    if (manager.closed) return false;
    if (!Number.isFinite(nowMs) || !Array.isArray(velocity) ||
        velocity.length !== 2 || !velocity.every(Number.isFinite)) {
      throw Error('Invalid corridor velocity or clock');
    }
    const [ix, iy] = tileAt(east, north);
    const speed = Math.hypot(...velocity);
    const [vx, vy] = speed < stopped ? [0, 0] : velocity;
    const moving = speed >= stopped;
    const horizon = Math.min(this.seconds, 3 + this.latency * this.waves);
    const p = this.last;
    if (p && p.ix === ix && p.iy === iy && nowMs >= p.at) {
      const moved = Math.hypot(east - p.east, north - p.north);
      // A crossing, a sudden turn/reversal, braking or a jump in position
      // must replace stale predictions without waiting for the next tick.
      const urgent = moved >= 6 || moving !== p.moving ||
        Math.abs(speed - p.speed) >= 4 ||
        (moving && vx * p.vx + vy * p.vy < turn * speed * p.speed);
      const samePath = moved < .1 && (!moving ||
        (vx === p.vx && vy === p.vy && horizon === p.horizon));
      if (!urgent && (nowMs - p.at < 160 || samePath)) return false;
    }

    manager.options.lookAheadSeconds = horizon;
    manager.options.maxLookAheadMeters = this.meters;
    manager.update(east, north, [vx, vy]);
    this.last = { east, north, ix, iy, speed, vx, vy, moving, horizon, at: nowMs };
    return true;
  }
}
