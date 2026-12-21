// Contacts per second, shared by the walk cycle and footstep audio.
// One full cycle contains two contacts, at phases 0.25 and 0.75.
export function stepRate(speed) {
  const v = Math.abs(speed);
  if (v < 0.12) return 0;
  if (v <= 1.65) return 2.05 * Math.sqrt(v / 1.65);
  return 2.05 + 1.1 * Math.min(1, (v - 1.65) / 3.75);
}

// Use the same road mesh and paving mask as the city. The grid doesn't
// classify unpaved surfaces, so estimate sand from the low coastal strip.
export function stepSurface(ground, { x, y }) {
  if (Number.isFinite(ground.roadAt?.(x, y))) return 'road';
  if (ground.pavedAt(x, y)) return 'paving';
  return ground.heightAt(x, y) < 3 ? 'sand' : 'grass';
}

export class StepClock {
  phase = 0;
  fall = 0;

  reset() {
    this.phase = this.fall = 0;
  }

  // A walker clears vertical speed on landing. Remember the descent, and
  // ignore the tiny drops at curbs. No catch-up bursts after a paused frame.
  update(player, dt) {
    if (!player.onFoot) {
      this.reset();
      return 0;
    }
    if (!player.grounded) {
      this.phase = 0;
      this.fall = Math.max(this.fall, -player.verticalSpeed);
      return 0;
    }
    const fall = this.fall;
    this.fall = 0;
    const rate = stepRate(player.speed);
    this.phase = rate ? this.phase + Math.min(dt, 0.1) * rate : 0;
    if (fall > 1.8) return 1 + Math.min(fall / 12, 0.6);
    if (this.phase < 0.5) return 0;
    this.phase -= 1;
    return 0.45 + 0.55 * Math.min(1, Math.abs(player.speed) / 5.4);
  }
}
