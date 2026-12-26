// Offline CPU replay. Keep the game's private population factory private
// in production, and expose it only to this process while importing actors.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { gunzipSync } from 'node:zlib';
import { decodeCity, Ground } from '../src/data.js';
import { roadSampler } from '../src/wheel-contact.js';
import { TrafficLights } from '../src/traffic.js';
import { distantCar } from '../src/distant-cars.js';
import { roadPoint } from '../src/babylon/district.js';
import { createDrive } from '../src/babylon/drive.js';
import { installBodies } from '../src/babylon/district-cast.js';
import { streetBodies } from '../src/babylon/street-fleet.js';
import { playerModel } from '../src/babylon/vehicle-streams.js';

const actors = new URL('../src/babylon/actors.js', import.meta.url);
const hook = registerHooks({
  load(url, context, next) {
    const result = next(url, context);
    if (url === actors.href) result.source += '\nexport { population };';
    return result;
  },
});
const { population } = await import(actors.href);
hook.deregister();

// Keep stdout machine-readable while preserving the game's startup logs.
console.info = console.error;
const read = (name) => readFileSync(new URL('../public/' + name, import.meta.url));
const json = (name) => JSON.parse(read('assets/' + name + '.json'));
const city = decodeCity(json('city'), read('assets/city.b64.txt').toString());
const props = json('props');
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
const signals = new TrafficLights(props.lights, city.arrays, ground);
const loadModel = (path) => {
  const bytes = read(path);
  return Uint8Array.from(path.endsWith('.gz') ? gunzipSync(bytes) : bytes).buffer;
};
const models = {};
for (const type of ['sedan', 'suv', 'hatch', 'van', 'pickup', 'wagon']) {
  const model = (models[type] = playerModel(loadModel('models/buceo/' + type + '-street.glb'), type, true));
  model.far = distantCar(type);
}
assert.ok(await streetBodies(models, loadModel));
installBodies(models, loadModel('models/buceo/district.glb.gz'));
for (const model of Object.values(models)) model.extendedLod = model.districtLod;
const [dx, , dz] = roadPoint(2, 1.65, 0);
const drive = createDrive(city, ground, { shape: 'sedan', x: -116 + dx, y: 188 - dz, heading: 0.559 }, true);
const sim = population(props, models, signals, ground, city.arrays, true, 'sedan');
drive.setVehicles(sim.vehicles);

export { drive, sim, signals };
