// Use the RAF timeline rather than sleeping or advancing the simulation by a
// constant amount. Keep fractional deadlines across non-divisible refresh rates.
export function cadence() {
  let due;
  return {
    deadline() {
      return due;
    },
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

// Use delivered frames, including missed deadlines. Require sustained
// pressure before dropping one tier and longer recovery before trying to
// restore it. Never feed the resize stalls back into the next window.
export function adaptiveScale() {
  let tier = 0,
    elapsed = 0,
    frames = 0,
    stable = 0,
    cooldown = 0;
  const steps = [1, 0.9, 0.8, 0.7];
  function reset() {
    elapsed = frames = stable = 0;
    cooldown = 0.75;
  }
  return {
    get ratio() {
      return steps[tier];
    },
    reset() {
      tier = 0;
      reset();
    },
    update(seconds, cap) {
      if (!(seconds > 0) || seconds > 0.5) {
        reset();
        return false;
      }
      if (cooldown > 0) {
        cooldown -= seconds;
        return false;
      }
      elapsed += seconds;
      frames++;
      if (elapsed < 2) return false;
      const fraction = frames / (elapsed * (cap || 60));
      elapsed = frames = 0;
      stable = fraction >= 0.97 ? stable + 1 : 0;
      const next =
        fraction < 0.89 ? Math.min(tier + 1, steps.length - 1) : stable >= 4 ? Math.max(tier - 1, 0) : tier;
      if (tier === next) return false;
      tier = next;
      reset();
      return true;
    },
  };
}

// RAF timestamps alternate e.g. 33.3 / 33.4 ms on 60 Hz displays.
// Allow sub-millisecond rounding without running the whole crowd twice.
// Integrate the actual elapsed time even when a delayed frame is split.
export function trafficSteps(seconds) {
  return Math.max(1, Math.ceil((seconds - 0.00075) * 30));
}
