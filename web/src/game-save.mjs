import { taxiSnapshot } from './taxi-economy.mjs';

// One slot per browser origin. Namespace the key as well as the data so an
// older build cannot overwrite a future format. Never persist live objects.
const VERSION = 1;
const KEY = 'montevideo-drive:game:v' + VERSION;
const choices = {
  quality: ['low', 'medium', 'high', 'ultra'],
  vehicle: ['sedan', 'hatch', 'suv', 'van'],
  weather: ['clear', 'cloudy', 'wet'],
};

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const within = (value, limit) => Number.isFinite(value) && Math.abs(value) <= limit;
const point = (p) => record(p) && within(p.x, 1400) && within(p.y, 1400);
const pose = (p) => (point(p) && within(p.heading, 1e6) ? { x: p.x, y: p.y, heading: p.heading } : null);
const validHour = (hour) => Number.isFinite(hour) && hour >= 0 && hour < 24;

// Validate world-space limits here. The scene resolves road, roof, object
// and traffic clearance against the current map before placing the player.
function snapshot(data, reading = false) {
  if (!record(data) || !['car', 'walk', 'drone'].includes(data.mode)) return null;
  for (const key of Object.keys(choices)) if (!choices[key].includes(data[key])) return null;
  if (data.hour !== null && !validHour(data.hour)) return null;

  const car = pose(data.car),
    walker = pose(data.walker);
  if ((data.car != null && !car) || (data.walker != null && !walker)) return null;
  // A walker observed from the drone still owns a parked car.
  if ((data.mode !== 'drone' || walker) && !car) return null;
  if ((data.mode === 'walk' && !walker) || (data.mode === 'car' && walker)) return null;

  let drone = null,
    destination = null;
  const d = data.drone;
  if (data.mode === 'drone' || d != null) {
    if (!point(d) || !within(d.z, 600) || d.z < 0 || !within(d.yaw, 1e6) || !within(d.pitch, Math.PI / 2))
      return null;
    drone = { x: d.x, y: d.y, z: d.z, yaw: d.yaw, pitch: d.pitch };
  }
  const goal = data.destination;
  if (goal != null) {
    if (!point(goal)) return null;
    destination = { x: goal.x, y: goal.y };
    if (typeof goal.name === 'string') {
      // Keep a short display label only. The HUD must render it as text.
      const name = goal.name
        // eslint-disable-next-line no-control-regex -- Remove control characters from saved labels.
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .trim()
        .slice(0, 120);
      if (name) destination.name = name;
    }
  }
  const { mode, quality, vehicle, weather, hour } = data;
  const state = { mode, car, walker, drone, destination, quality, vehicle, weather, hour };
  // Older v1 saves have no ledger. Salvage the rest if the optional
  // ledger is corrupt, but never overwrite a good save with a bad one.
  if (data.taxi !== undefined) {
    const taxi = taxiSnapshot(data.taxi);
    if (taxi) state.taxi = taxi;
    else if (!reading) return null;
  }
  const trip = data.taxiTrip;
  if (
    mode === 'car' &&
    state.taxi &&
    record(trip) &&
    trip.id === state.taxi.trips + 1 &&
    point(trip.origin) &&
    typeof trip.occupied === 'boolean' &&
    [trip.pickup, trip.dropoff].every((name) => typeof name === 'string' && name.length <= 120) &&
    Number.isSafeInteger(trip.incidents) &&
    trip.incidents >= 0 &&
    Number.isFinite(trip.elapsed) &&
    trip.elapsed >= 0
  ) {
    const { id, pickup, dropoff, occupied, elapsed, incidents } = trip;
    state.taxiTrip = {
      id,
      pickup,
      dropoff,
      origin: { x: trip.origin.x, y: trip.origin.y },
      occupied,
      elapsed,
      incidents,
    };
  }
  return state;
}

// Pass a detached URLSearchParams. Explicit parameters (including empty
// values) always win. Null hour leaves the local Montevideo clock running.
export function applyPreferences(params, saved) {
  if (!saved || params.has('test')) return params;
  for (const key of Object.keys(choices)) {
    if (!params.has(key) && choices[key].includes(saved[key])) params.set(key, saved[key]);
  }
  if (!params.has('hour') && validHour(saved.hour)) params.set('hour', String(saved.hour));
  return params;
}

// saved is the last validated snapshot or null. Operations return false
// on failure and keep the last usable state. Test mode never opens storage.
export function createGameSave(params, storage) {
  let saved = null;
  if (params.has('test')) storage = null;
  try {
    // Accessing the localStorage property itself can raise SecurityError.
    if (storage === undefined) storage = globalThis.localStorage;
    const raw = storage?.getItem(KEY);
    if (typeof raw === 'string' && raw.length <= 4096) {
      const data = JSON.parse(raw);
      if (data?.version === VERSION) saved = snapshot(data, true);
    }
  } catch {
    /* Blocked storage or corrupt data. A later save may still work. */
  }

  return {
    get saved() {
      return saved;
    },
    write(data) {
      if (!storage) return false;
      try {
        const next = snapshot(data);
        if (!next) return false;
        storage.setItem(KEY, JSON.stringify({ version: VERSION, ...next }));
        saved = next;
        return true;
      } catch {
        return false;
      }
    },
    clear() {
      if (!storage) return false;
      try {
        storage.removeItem(KEY);
        saved = null;
        return true;
      } catch {
        return false;
      }
    },
  };
}
