// The duration doubles as a shared clock. Both members copy the same remaining pause.
export const mateSeconds = 14;
const conversationSeconds = 10;

// Leave the authored storefront, its neighbours and marked crossings alone.
// Only pair adjacent slots so a density change can safely omit either walker.
export function seedSidewalk(people) {
  for (let i = 12; i < people.length; i++) {
    const p = people[i];
    if (p.path.dir) continue;
    p.pace = p.speed;
    p.restAt = 8 + ((i * 17) % 29);
    p.pair = 0;
    p.social = 0;
    p.meetings = 0;
    const other = people[i + 1];
    if (i % 12 || !other || other.path.dir || p.path.lengths.at(-1) < 30) continue;
    p.pair = i;
    p.side = -0.42;
    Object.assign(other, {
      pair: -i,
      path: p.path,
      dir: p.dir,
      s: p.s,
      side: 0.42,
      speed: p.speed,
      pace: p.pace,
      restAt: p.restAt,
    });
    i++;
  }
}

// Derive pace from distance so blocked walkers and hidden poses stay in sync.
export function sidewalkStep(p, len, companion) {
  if (p.travel >= p.restAt && p.s > 4 && p.s < len - 4) {
    p.pause = 1.2 + p.phase * 0.32;
    if (companion) {
      p.social = (p.pair / 12 + p.meetings) % 2 ? mateSeconds : conversationSeconds;
      p.meetings++;
      p.pause = p.social;
    }
    p.restAt = p.travel + 32 + p.phase * 3;
    return false;
  }
  const wave = Math.sin(p.phase + p.travel * 0.36);
  p.speed = Math.max(1, Math.min(1.6, p.pace + 0.08 * wave));
  return true;
}

// Both members rotate in place, independent of packing and camera time.
export function socialTurn(p) {
  if (!p.social) return 0;
  const t = Math.min(1, Math.max(0, Math.min(p.social - p.pause, p.pause) / 0.8));
  return ((Math.sign(p.pair) * p.dir * Math.PI) / 2) * t * t * (3 - 2 * t);
}
