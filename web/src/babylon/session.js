import { createGameSave } from '../game-save.mjs';
import { selectedVehicle } from './vehicles.js';
import { preferences, persist } from './preferences.js';

const slot = 'montevideo.babylon.game.v1';
const optionsKey = slot + '.options';

// Separate the game, measurement lab and legacy saves. The common GE
// validator owns player poses, destinations, fares and in-flight trips.
export function weatherFlags(weather) {
  return {
    cloudy: weather === 'cloudy',
    storm: weather === 'rain',
    wet: weather === 'rain' || weather === 'wet',
  };
}

// Keep the explicit opt-out and existing MSAA choice. The comparison
// always starts on spatial AA unless the caller requests reverse order.
export function temporalPlay(params, settings) {
  if (settings.webgl || !(settings.stablePlay || settings.showcase)) return false;
  if (params.has('temporal')) return params.get('temporal') === '1';
  return !!settings.stablePlay && settings.aa && !settings.msaa && params.get('pair') !== 'temporal';
}

// Regular Play has the glTF loader through the urban cast bundle. Keep
// compatibility startup and the independent review scenes on their own paths.
export function usesPlayFrontage(params, { stablePlay, webgl, urban }) {
  return (
    !!stablePlay &&
    !webgl &&
    !!urban &&
    !['solano', 'pair', 'corridor', 'frontage'].some((key) => params.has(key))
  );
}

export function gameSession(params, storage = () => localStorage) {
  const testing = params.has('test');
  const save = createGameSave(params, {
    getItem: () => storage().getItem(slot),
    setItem: (_, value) => storage().setItem(slot, value),
    removeItem: () => storage().removeItem(slot),
  });
  let options;
  try {
    if (!testing) options = JSON.parse(storage().getItem(optionsKey));
  } catch {
    /* Use defaults when storage is inaccessible or malformed. */
  }
  const graphics = () => ({
    getItem: () => storage().getItem(slot + '.graphics'),
    setItem: (_, value) => storage().setItem(slot + '.graphics', value),
  });
  const prefs = preferences(testing ? () => null : graphics);
  const { level, cap, height, cars, people, ...effects } = prefs;
  const hour = params.has('hour') ? Number(params.get('hour')) : save.saved?.hour;
  const weather = params.get('weather') ?? (save.saved && options?.rain ? 'rain' : save.saved?.weather);
  const quality = params.get('quality');
  const session = {
    save,
    level: quality === 'ultra' ? 2 : quality === 'high' ? 1 : level,
    cap: params.get('fps') === '60' ? 60 : params.get('fps') === '30' ? 30 : cap,
    height,
    population: { cars, people },
    get quality() {
      return ['medium', 'high', 'ultra', 'ultra'][this.level];
    },
    get weather() {
      return settings.wet ? 'wet' : settings.cloudy ? 'cloudy' : 'clear';
    },
    get hour() {
      return settings.hour;
    },
    remember() {
      if (testing) return;
      persist(graphics, {
        ...settings,
        ...this.population,
        level: this.level,
        height: this.height,
        cap: this.cap,
      });
      try {
        storage().setItem(optionsKey, JSON.stringify({ vehicle: settings.vehicle, rain: settings.storm }));
      } catch {
        /* Continue with in-memory settings if storage is unavailable. */
      }
    },
  };
  const settings = {
    integral: true,
    session,
    vehicle: selectedVehicle(params.get('vehicle') ?? options?.vehicle ?? save.saved?.vehicle),
    hour: Number.isFinite(hour) && hour >= 0 && hour < 24 ? hour : 12,
    ...weatherFlags(weather),
    ao: true,
    aa: true,
    msaa: false,
    sharp: params.has('rivera') || params.get('stability') === '0',
    adaptive: false,
    bounce: true,
    shadows: true,
    bloom: true,
    graded: true,
    planar: true,
    ssr: false,
    ...effects,
  };
  return { session, settings };
}
