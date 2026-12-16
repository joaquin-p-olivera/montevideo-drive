import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity, Ground } from '../src/data.js';
import { roadSampler } from '../src/wheel-contact.js';
import { createFootPhysics } from '../src/foot-physics.mjs';
import { vehicleBody } from '../src/vehicle-contact.mjs';
import { buildPlaces } from '../src/navigation-places.mjs';
import { createRouter } from '../src/navigation-router.mjs';

const asset = name => readFileSync(new URL('../public/assets/' + name, import.meta.url), 'utf8');
const props = JSON.parse(asset('props.json'));
const city = decodeCity(JSON.parse(asset('city.json')), asset('city.b64.txt'));
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
ground.sidewalkAt = roadSampler({ road_pos: city.arrays.sidewalk_pos, road_idx: city.arrays.sidewalk_idx });
const places = buildPlaces(props, city, ground);

test('Buceo pins are distinct, walkable sidewalk approaches clear of parked cars', t => {
  const parked = props.cars.map(([x, y, , heading]) => vehicleBody(x, y, heading));
  const physics = createFootPhysics({ ground, obstacles: () => parked });
  t.after(() => physics.dispose());
  assert.equal(places.length, 17);
  assert.equal(new Set(places.map(p => p.id)).size, places.length);
  assert.equal(new Set(places.map(p => p.name)).size, places.length);
  for (const place of places) {
    const { name, x, y, category } = place;
    assert.ok(Number.isFinite(ground.sidewalkAt(x, y)), name);
    assert.ok(physics.canStand(x, y), name);
    assert.ok(places.every(p => p === place || Math.hypot(p.x - x, p.y - y) > 15), name);
    if (category === 'Cruces') {
      assert.ok(props.furniture.names.some(s => Math.hypot(s.x - x, s.y - y) < 17), name);
    }
    if (category === 'Paradas') {
      assert.ok(props.stops.some(([a, b]) => Math.hypot(a - x, b - y) < 3), name);
    }
  }
});

test('local anchors stay in Buceo and missing stops are omitted', () => {
  assert.deepEqual(buildPlaces({}, city, ground), []);
  assert.deepEqual(buildPlaces({ ...props, stops: [] }, city, ground),
    places.filter(p => p.category !== 'Paradas'));
  const covered = { roofAt: () => 12, heightAt: () => 1 };
  assert.deepEqual(buildPlaces(props, city, covered), []);
});

test('Solano and Rivera approaches reach all pins on foot and the core destinations by car', () => {
  const route = createRouter(props.network, props.walkways, ground);
  const origins = [[-34.42, 116.59], [-166.15, 294], [127.04, 334.88], [217.62, 382.3]];
  for (const [x, y] of origins) {
    for (const destination of places) {
      const label = [x, y, destination.name].join(' ');
      assert.ok(route({ x, y }, destination, 'walk'), label);
      // The survey omits legal connections into these three corridors.
      if (!['parador', 'paseo', 'parada-verdi'].includes(destination.id)) {
        assert.ok(route({ x, y }, destination, 'car'), label);
      }
    }
  }
});
