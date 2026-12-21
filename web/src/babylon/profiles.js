// All profiles keep the selected look. The chosen population is a total,
// not a count of meshes visible to the camera.
export const profiles = [
  ['Normal', 1920, 1080, 30, 50],
  ['Alta', 1920, 1080, 60, 100],
  ['Ultra', 1920, 1080, 100, 200],
  ['Extrema', 2560, 1440, 150, 300],
  ['4K', 3840, 2160, 60, 100],
].map(([name, width, height, cars, people]) => ({ name, width, height, cars, people }));

export function checkProfile(level, state, resolution = {}) {
  const profile = { ...profiles[level], ...resolution };
  for (const key of ['width', 'height', 'cars', 'people']) {
    if (state[key] !== profile[key])
      throw Error(profile.name + ' · ' + key + ' ' + state[key] + ' ≠ ' + profile[key]);
  }
}
export function diagnostics(intervals, distances) {
  const sorted = intervals.slice().sort((a, b) => a - b);
  return {
    lapsM: distances.map((x) => +x.toFixed(2)),
    completed: distances.length === 3 && distances.every((d) => d > 100),
    p99Ms: +sorted[Math.ceil(0.99 * sorted.length) - 1].toFixed(2),
    maxMs: +sorted.at(-1).toFixed(2),
    over25Ms: sorted.filter((x) => x > 25).length,
    over50Ms: sorted.filter((x) => x > 50).length,
  };
}
