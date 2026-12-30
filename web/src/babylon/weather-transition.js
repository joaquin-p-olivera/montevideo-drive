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
