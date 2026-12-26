import { NullEngine, Scene } from '@babylonjs/core';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createActors } from '../../src/babylon/actors.js';
import { loadCivilian } from '../../src/babylon/civilian.js';
import { decodeCity, Ground } from '../../src/data.js';
import { TrafficLights } from '../../src/traffic.js';
import { Pedestrians } from '../../src/pedestrians.js';
import { roadSampler } from '../../src/wheel-contact.js';

const file = (path) => readFile(new URL('../../public/' + path, import.meta.url));
const asset = async (name) => JSON.parse(await file('assets/' + name + '.json'));
test('Buceo selects a resting pair from the seeded population and frees the mate on camera exit', async (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  t.mock.method(globalThis, 'fetch', async (path) => new Response(await file(path)));
  const city = decodeCity(await asset('city'), String(await file('assets/city.b64.txt')));
  const props = await asset('props');
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  const lights = new TrafficLights(props.lights, city.arrays, ground);
  const load = async (role, filename) =>
    loadCivilian(scene, role, new Uint8Array(await file('models/buceo/rocketbox/' + filename + '.glb')));
  const wardrobe = {
    commuter: await load('commuter', 'civilian'),
    resident: await load('resident', 'resident'),
  };
  const actors = await createActors(
    scene,
    city,
    ground,
    props,
    lights,
    true,
    'sedan',
    undefined,
    undefined,
    true,
    false,
    wardrobe,
    true
  );
  const player = { x: -113.4, y: 187.66, z: 15, heading: 0.559, speed: 0 };
  const steps = t.mock.method(Pedestrians.prototype, 'update');
  actors.update(0, player, 2);
  const crowd = steps.mock.calls[0].this;
  // Search real pairs across the district. Neither pose, rest times nor routes are overridden.
  for (let frame = 0; frame < 300; frame++) {
    actors.update(0.1, player, 2);
    const pair = crowd.people.find((p) => p.pair > 0 && p.social === 14 && p.pause < 12 && p.pause > 3);
    if (!pair) continue;
    const [x, y, z] = pair.path.pts[pair.segment];
    actors.update(0, player, 2, undefined, { x, y, z: z + 1.5 });
    const cup = scene.getMeshByName('Mate');
    if (!cup?.isEnabled()) continue;
    assert.equal(actors.stats().skinnedWalkers, 2);
    actors.update(0, player, 2, undefined, { x: x + 1000, y, z });
    assert.equal(cup.isEnabled(), false);
    return;
  }
  assert.fail('No visible mate on the seeded Buceo sidewalks');
});
