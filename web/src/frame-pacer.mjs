// The playable loop has a single budget. Old URL and browser preferences
// cannot change it. Manual test frames and the separate lab own their clocks.
export const GAME_FPS = 30;
const period = 1000 / GAME_FPS;

export function gameQuality(params, mobile) {
  const requested = params.get('quality');
  if (params.get('test') === '1' && ['low', 'medium', 'high', 'ultra'].includes(requested)) {
    return requested;
  }
  return mobile ? 'medium' : 'ultra';
}

export class FramePacer {
  reset() {
    this.last = undefined;
    this.next = undefined;
  }

  // Carry fractional deadlines across refreshes. Allow for the browser's
  // rounded timestamps, but never build a catch-up queue after a stall.
  sample(t) {
    if (this.next !== undefined && t + 0.5 < this.next) return null;
    const dt = this.last === undefined ? 0 : (t - this.last) / 1000;
    if (this.next === undefined || t - this.next >= period) this.next = t;
    this.next += period;
    this.last = t;
    return dt;
  }
}
