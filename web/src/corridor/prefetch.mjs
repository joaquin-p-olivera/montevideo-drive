import { tileAt } from '../world/grid.mjs';
import { LAYERS } from '../world/streaming.mjs';

const stopped = 0.5; // m/s, ignore idle physics jitter
const turn = Math.cos((20 * Math.PI) / 180);

// Only adjust the forward horizon and update cadence. StreamManager owns
// spatial selection, limits, dependencies, cancellation and disposal.
export class CorridorPrefetch {
  constructor(manager, stabilize = false) {
    this.stabilize = stabilize;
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
    this.latency = Math.max(seconds, 0.92 * this.latency + 0.08 * seconds);
  }

  update(east, north, velocity = [0, 0], nowMs = performance.now()) {
    const manager = this.manager;
    if (manager.closed) return false;
    if (
      !Number.isFinite(nowMs) ||
      !Array.isArray(velocity) ||
      velocity.length !== 2 ||
      !velocity.every(Number.isFinite)
    ) {
      throw Error('Invalid corridor velocity or clock');
    }
    const [ix, iy] = tileAt(east, north);
    const speed = Math.hypot(...velocity);
    const [vx, vy] = speed < stopped ? [0, 0] : velocity;
    const moving = speed >= stopped;
    let horizon = Math.min(this.seconds, 3 + this.latency * this.waves);
    const p = this.last;
    // One slow layer can be followed by a burst of cache hits. Do not
    // retract the forward edge across pending work in that burst. Only
    // preserve the previous physical distance, less actual displacement.
    // Turns, a hard brake, a teleport or a clock reset always win.
    if (
      this.stabilize &&
      manager.pending.size &&
      p?.moving &&
      moving &&
      nowMs >= p.at &&
      nowMs - p.at < 500 &&
      Math.abs(speed - p.speed) < 4 &&
      vx * p.vx + vy * p.vy >= turn * speed * p.speed
    ) {
      const moved = Math.hypot(east - p.east, north - p.north);
      const prior = Math.min(this.meters, p.horizon * p.speed);
      horizon = Math.min(this.seconds, Math.max(horizon, (prior - moved) / speed));
    }
    if (p && p.ix === ix && p.iy === iy && nowMs >= p.at) {
      const moved = Math.hypot(east - p.east, north - p.north);
      // A crossing, a sudden turn/reversal, braking or a jump in position
      // must replace stale predictions without waiting for the next tick.
      const urgent =
        moved >= 6 ||
        moving !== p.moving ||
        Math.abs(speed - p.speed) >= 4 ||
        (moving && vx * p.vx + vy * p.vy < turn * speed * p.speed);
      const samePath = moved < 0.1 && (!moving || (vx === p.vx && vy === p.vy && horizon === p.horizon));
      if (!urgent && (nowMs - p.at < 160 || samePath)) return false;
    }

    manager.options.lookAheadSeconds = horizon;
    manager.options.maxLookAheadMeters = this.meters;
    manager.update(east, north, [vx, vy]);
    this.last = { east, north, ix, iy, speed, vx, vy, moving, horizon, at: nowMs };
    return true;
  }
}
