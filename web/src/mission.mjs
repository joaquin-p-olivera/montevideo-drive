// The caller supplies proximity to the current stop and controls the clock.
// Both stops require an uninterrupted stationary interval, in seconds.
const HOLD = 0.5;
const TRANSFER = 2.5;
const EPSILON = 1e-9;

export class Mission {
  constructor() {
    this.reset();
  }

  reset() {
    this.phase = 'idle';
    this.job = null;
    this.elapsed = 0;
    this.dwell = 0;
  }

  get progress() {
    if (this.phase === 'complete') return 1;
    if (this.phase !== 'boarding' && this.phase !== 'exiting') return 0;
    return Math.max(0, Math.min(1, (this.dwell - HOLD) / TRANSFER));
  }

  start(job) {
    if (!job || typeof job !== 'object') return false;
    if (!['idle', 'complete', 'cancelled'].includes(this.phase)) return false;
    this.reset();
    this.job = job;
    this.phase = 'pickup';
    return true;
  }

  cancel() {
    if (['idle', 'complete', 'cancelled'].includes(this.phase)) return false;
    this.phase = 'cancelled';
    this.dwell = 0;
    return true;
  }

  retry() {
    return this.phase === 'cancelled' && this.start(this.job);
  }

  update(dt, { near, stopped }) {
    if (!Number.isFinite(dt) || dt <= 0) return this.phase;
    const pickup = this.phase === 'pickup' || this.phase === 'boarding';
    if (!pickup && this.phase !== 'ride' && this.phase !== 'exiting') return this.phase;

    if (!near || !stopped) {
      this.dwell = 0;
      this.phase = pickup ? 'pickup' : 'ride';
      if (!pickup) this.elapsed += dt;
      return this.phase;
    }

    // Time only the occupied ride, including the final stop confirmation.
    // Split frames at boundaries so the fare clock is independent of FPS.
    if (!pickup) this.elapsed += Math.min(dt, Math.max(0, HOLD - this.dwell));
    this.dwell += dt;
    if (this.dwell + EPSILON >= HOLD + TRANSFER) {
      if (pickup) this.elapsed += Math.max(0, this.dwell - HOLD - TRANSFER);
      this.dwell = 0;
      this.phase = pickup ? 'ride' : 'complete';
      // The current proximity sample belongs to this stop only. Never use
      // the same sample to confirm arrival at the next destination.
    } else if (this.dwell + EPSILON >= HOLD) {
      this.phase = pickup ? 'boarding' : 'exiting';
    }
    return this.phase;
  }
}
