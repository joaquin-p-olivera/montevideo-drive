// Blend only visual weights. Gameplay, traction and saved settings keep the
// selected preset. The first frame and restored saves need no fade from clear.
export function weatherTransition(duration = 1.6) {
  let source, target, current;
  let elapsed = 0;
  const keys = ['cloudy', 'storm', 'wet'];
  return {
    get current() {
      return current;
    },
    select(style, animate = true) {
      const next = Object.fromEntries(keys.map((key) => [key, Number(!!style[key])]));
      if (animate && target && keys.every((key) => target[key] === next[key])) return;
      target = next;
      source = animate ? current : undefined;
      current = { ...(source ?? target) };
      elapsed = source ? 0 : duration;
    },
    advance(dt) {
      if (!source || !(dt > 0) || elapsed >= duration) return false;
      elapsed = Math.min(duration, elapsed + dt);
      const x = elapsed / duration;
      const weight = x * x * (3 - 2 * x);
      for (const key of keys)
        current[key] = x === 1 ? target[key] : source[key] * (1 - weight) + target[key] * weight;
      return true;
    },
  };
}

// Test-only input for the ordinary animation loop. Changing controls on
// simulation time preserves two complete fades even when frames are late.
// Browser timestamps remain independent of the capped simulation delta.
export function weatherReview() {
  let elapsed = 0;
  const events = [];
  const timeline = [
    [0, 'start'],
    [0.45, 'rain'],
    [2.35, 'clear'],
    [4.5, 'end'],
  ];
  return {
    events,
    get done() {
      return events.length === timeline.length;
    },
    advance(dt, keys, select, { x, y, mode, speed }) {
      if (this.done) return;
      const [at, action] = timeline[events.length];
      if (elapsed < 2.35) keys.add('KeyW');
      if (elapsed >= at) {
        if (action === 'clear') keys.delete('KeyW');
        if (action === 'clear' || action === 'rain') select(action);
        events.push({ action, t: elapsed, stamp: Date.now(), x, y, mode, speed });
      }
      elapsed += dt;
    },
  };
}
