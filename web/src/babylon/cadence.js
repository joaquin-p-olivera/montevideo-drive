// Use the RAF timeline rather than sleeping or advancing the simulation by a
// constant amount. Keep fractional deadlines across non-divisible refresh rates.
export function cadence() {
  let due;
  return {
    reset() {
      due = undefined;
    },
    ready(now, fps) {
      if (!fps) return true;
      if (due !== undefined && now + 0.75 < due) return false;
      const period = 1000 / fps;
      if (due === undefined || now - due >= period) due = now;
      due += period;
      return true;
    },
  };
}
