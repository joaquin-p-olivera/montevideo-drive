const key = 'montevideo.babylon.drive.v1';
const choices = { cap: [30, 60, 0], height: [1080, 900, 720, 0], level: [1, 0, 2, 3] };
const counts = { cars: [30, 60, 100, 150], people: [50, 100, 200, 300] };
const effects = [
  'aa',
  'msaa',
  'ao',
  'bloom',
  'bounce',
  'shadows',
  'ssr',
  'planar',
  'graded',
  'sharp',
  'adaptive',
];
export function preferences(storage) {
  let saved;
  try {
    saved = JSON.parse(storage().getItem(key));
  } catch {
    /* Use defaults when storage is inaccessible or malformed. */
  }
  const prefs = {};
  for (const [k, allowed] of Object.entries(choices))
    prefs[k] = allowed.includes(saved?.[k]) ? saved[k] : allowed[0];
  for (const [k, allowed] of Object.entries(counts)) if (allowed.includes(saved?.[k])) prefs[k] = saved[k];
  for (const k of effects) if (typeof saved?.[k] === 'boolean') prefs[k] = saved[k];
  return prefs;
}
export function persist(storage, options) {
  const fields = [...Object.keys(choices), ...Object.keys(counts), ...effects];
  try {
    storage().setItem(key, JSON.stringify(Object.fromEntries(fields.map((k) => [k, options[k]]))));
  } catch {
    /* Continue with in-memory settings if storage is unavailable. */
  }
}

// Preserve the viewport aspect and avoid supersampling small windows.
export function driveSize(w, h, limit) {
  const ratio = limit ? Math.min(1, limit / h, (limit * 16) / (9 * w)) : 1;
  return [w, h].map((n) => Math.max(1, Math.round(n * ratio)));
}
