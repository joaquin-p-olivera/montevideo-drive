import { busControl } from '../../src/babylon/bus-control.js';
import { honk, reactionFrame } from '../../src/babylon/pedestrian-reactions.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { Mesh, Scene, NullEngine } from '@babylonjs/core';
import { createDrive } from '../../src/babylon/drive.js';
import { profiles } from '../../src/babylon/profiles.js';
import { route, routeKeys } from '../../src/babylon/stress.js';
import { playerModel } from '../../src/babylon/vehicle-streams.js';
import { createActors } from '../../src/babylon/actors.js';
import { decodeCity, Ground } from '../../src/data.js';
import { TrafficLights } from '../../src/traffic.js';
import { vehicleContact } from '../../src/vehicle-contact.mjs';
import { roadSampler } from '../../src/wheel-contact.js';

const file = (path) => readFile(new URL('../../public/' + path, import.meta.url));
const asset = async (name) => JSON.parse(await file('assets/' + name + '.json'));

async function district(t, integral = false, options = []) {
  const loaded = [];
  // Stub only transport so a failed native decode or a fallback cannot
  // silently turn this into a test of the procedural models.
  const warnings = t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async (path) => {
    const bytes = await file(path);
    loaded.push(path);
    return new Response(bytes);
  });
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const props = await asset('props');
  const city = decodeCity(await asset('city'), String(await file('assets/city.b64.txt')));
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  const lights = new TrafficLights(props.lights, city.arrays, ground);
  // Babylon caches the matrices returned by thinInstanceGetWorldMatrices.
  // Inspect the live upload buffer instead, just as the backend does.
  const instanceBuffers = t.mock.method(Mesh.prototype, 'thinInstanceSetBuffer');
  const actors = await createActors(scene, city, ground, props, lights, integral, ...options);
  assert.equal(new Set(loaded).size, 6);
  assert.ok(!warnings.mock.calls.some((c) => c.arguments[0] === 'Using lower detail vehicle'));
  return { scene, city, ground, actors, lights, instanceBuffers };
}

test('normal Play includes only close live sedan drivers, never parked instances', async (t) => {
  const bytes = await file('models/buceo/sedan-player.glb');
  const sedan = playerModel(Uint8Array.from(bytes).buffer, 'sedan', true);
  const urban = { seed() {}, update() {}, replaced: new Set() };
  const { actors, scene, instanceBuffers } = await district(t, true, [
    'sedan',
    undefined,
    sedan,
    false,
    false,
    undefined,
    false,
    urban,
  ]);
  const player = { x: -113.4, y: 187.66, z: 15, heading: 0.559, speed: 0 };
  actors.update(0, player, 1);
  const mesh = scene.getMeshByName('npc-driver');
  assert.ok(mesh);
  const matrices = instanceBuffers.mock.calls.find((c) => c.this === mesh && c.arguments[0] === 'matrix')
    .arguments[1];
  const live = actors.traffic.fleets.get('sedan');
  const near = live.batches[2].body;
  assert.equal(matrices.length, near.instanceMatrix.array.length);
  live.setPose(0, -112, 188, 15, 0, { x: player.x, y: 15, z: -player.y });
  live.commit();
  actors.submit();
  assert.ok(mesh.isEnabled());
  assert.equal(mesh.thinInstanceCount, 1);
  assert.equal(matrices[12], 4);
  live.commit();
  actors.submit();
  assert.ok(!mesh.isEnabled());
});

test('WebGPU actors use the local GLBs, walkways, signals and directed traffic', async (t) => {
  const { scene, city, ground, actors, lights, instanceBuffers } = await district(t);
  const player = { x: -113.4, y: 187.66, z: 15, heading: 0.559, speed: 0 };
  const { vehicles } = actors;
  const poses = () => vehicles.map(({ x, y, heading }) => [x, y, heading]);
  const person = scene.getMeshByName('npc-person');
  const posesBuffer = instanceBuffers.mock.calls.find(
    (call) => call.this === person && call.arguments[0] === 'matrix'
  ).arguments[1];
  const position = () => posesBuffer.slice(12, 15);
  for (const level of [0, 1, 2]) {
    actors.update(0, player, level);
    // Even empty batches must retain the instanced shader variant when
    // scene readiness is rechecked after changing the population.
    for (const mesh of scene.meshes) assert.ok(mesh.hasThinInstances, mesh.name);
    const stats = actors.stats();
    assert.equal(stats.cars, [4, 8, 14][level]);
    assert.equal(stats.people, [8, 20, 40][level]);
    assert.equal(vehicles.length, stats.cars);
    assert.ok(stats.near && stats.far && stats.visiblePeople);
    assert.equal(lights.stateAt(-97.92, 201.6, [0.85, 0.53], 0) === null, false);
    assert.equal(lights.items.find((l) => l.group === 34 && l.axis === 0).state, 'green');
    assert.ok(vehicles.every((v) => v.driver.edge.rules.direction !== 'unknown'));
    const before = poses(),
      walker = position();
    assert.ok(Math.abs(walker[0] - 7) < 1 && Math.abs(walker[2] - 2) < 1);
    for (let tick = 0; tick < 90; tick++) {
      actors.update(1 / 30, player, level);
      assert.ok(vehicles.every((v) => !vehicleContact(player.x, player.y, player.heading, v)));
    }
    assert.notDeepEqual(poses(), before);
    assert.notDeepEqual(position(), walker);
    actors.reset();
    actors.update(0, player, level);
    assert.deepEqual(poses(), before);
    assert.deepEqual(position(), walker);
  }
  const drive = createDrive(city, ground, { x: -113.429369435, y: 187.6618306634, heading: 0.559 });
  drive.setVehicles(vehicles);
  for (const level of [0, 1, 2]) {
    actors.reset();
    drive.reset();
    actors.update(0, drive.state(), level);
    for (let tick = 0; tick < 520; tick++) {
      drive.step(1 / 60, routeKeys(tick));
      const state = drive.state();
      actors.update(1 / 60, state, level);
      assert.ok(!state.collided, 'Contact at tick ' + tick + ' on level ' + level);
      assert.ok(vehicles.every((v) => !vehicleContact(state.x, state.y, state.heading, v)));
    }
    const { x, y } = drive.state();
    assert.ok(Math.hypot(x + 34.42, y - 116.59) < 2, 'Arrive at Verdi');
  }
  actors.reset();
  actors.update(0, player, 2);
  const blocking = vehicles[0];
  actors.reset();
  actors.update(0, { ...player, x: blocking.x, y: blocking.y }, 2);
  assert.ok(!vehicles.includes(blocking));
  for (const mesh of scene.meshes) {
    assert.ok(mesh.getVerticesData('position').every(Number.isFinite));
    assert.ok(mesh.getVerticesData('color').every(Number.isFinite));
    assert.ok(mesh.getIndices().every((i) => i < mesh.getTotalVertices()));
  }
});

for (const integral of [false, true]) {
  test(`Rivera turn on wet roads with live traffic (integral=${integral})`, async (t) => {
    const { city, ground, actors } = await district(t, integral);
    const start = { x: -113.429369435, y: 187.6618306634, heading: 0.559 };
    for (const model of ['gt', 'taxi']) {
      const drive = createDrive(city, ground, { ...start, model }, integral);
      drive.setVehicles(actors.vehicles);
      for (const wet of [0.65, 1]) {
        drive.reset();
        actors.reset();
        actors.update(0, drive.state(), 1);
        const advance = route({
          drive,
          engine: { setPose() {} },
          step(dt, keys) {
            drive.car.wet = wet;
            drive.step(dt, keys);
            const state = drive.state();
            assert.ok(!state.collided, `Contact on ${model} with wet=${wet} at ${state.distance} m`);
            assert.ok(Number.isFinite(ground.roadAt(state.x, state.y)));
            actors.update(dt, state, 1);
          },
        });
        advance(260 / 60);
        advance(520 / 60);
        const { x, y, distance, heading } = drive.state();
        assert.ok(Math.abs(heading + 0.93) < 0.02);
        if (model === 'taxi') {
          assert.ok(distance > (wet === 1 ? 90 : 105));
        } else {
          assert.ok(distance > 115);
          assert.ok(Math.hypot(x + 34.42, y - 116.59) < 2, 'Arrive at Verdi');
        }
      }
    }
  });
}

test('full Buceo populations, parked LODs and an unobstructed filmed run in all five profiles', async (t) => {
  const { scene, city, ground, actors } = await district(t, true);
  const start = { x: -113.429369435, y: 187.6618306634, heading: 0.559 };
  const drive = createDrive(city, ground, start, true);
  const { vehicles } = actors;
  drive.setVehicles(vehicles);
  const paint = scene.meshes.filter((mesh) => mesh.name === 'npc-paint');
  assert.equal(paint.length, 12, 'six shared models, two LODs');
  actors.reset();
  actors.update(0, drive.state(), 1, { cars: 30, people: 200 });
  assert.equal(actors.stats().cars, 30);
  assert.equal(actors.stats().people, 200);
  assert.equal(vehicles.filter((v) => v.driver).length, 30);
  for (const [level, { cars, people }] of profiles.entries()) {
    actors.reset();
    drive.reset();
    actors.update(0, drive.state(), level);
    const stats = actors.stats();
    assert.equal(stats.cars, cars);
    assert.equal(stats.people, people);
    assert.equal(stats.parked, 153);
    assert.equal(stats.parked, actors.parkedBodies.length);
    assert.ok(stats.visibleParked > 10 && stats.visibleParked < stats.parked);
    assert.equal(vehicles.filter((v) => v.driver).length, cars);
    assert.equal(vehicles.length, cars + stats.parked);
    assert.equal(
      paint.reduce((sum, m) => sum + (m.isEnabled() ? m.thinInstanceCount : 0), 0),
      stats.near + stats.far + stats.visibleParked
    );
    const roads = new Set();
    for (const [j, body] of vehicles.entries()) {
      const npc = body.driver;
      if (npc) {
        const { name, direction } = npc.edge.rules;
        if (direction === 'forward' || direction === 'reverse')
          assert.equal(npc.forward, direction === 'forward');
        roads.add(name);
      }
      for (let k = 0; k < j; k++) {
        const other = vehicles[k];
        if (Math.abs(other.x - body.x) < 6 && Math.abs(other.y - body.y) < 6)
          assert.ok(
            !vehicleContact(body.x, body.y, body.heading, other, body),
            'Overlapping initial positions'
          );
      }
    }
    assert.ok(roads.size >= 6);
    let tick = 0;
    const advance = route({
      drive,
      engine: { setPose() {} },
      step(dt, keys) {
        drive.step(dt, keys);
        assert.ok(!drive.state().collided);
        actors.update(dt, drive.state(), level);
        if (++tick % 60 === 0 || tick === 520) {
          for (let j = 0; j < cars; j++) {
            const body = vehicles[j];
            for (let k = j + 1; k < vehicles.length; k++) {
              const other = vehicles[k];
              if (Math.abs(other.x - body.x) < 6 && Math.abs(other.y - body.y) < 6)
                assert.ok(
                  !vehicleContact(body.x, body.y, body.heading, other, body),
                  'Traffic overlap at tick ' + tick
                );
            }
          }
        }
      },
    });
    advance(520 / 60);
    assert.ok(Math.hypot(drive.state().x + 34.42, drive.state().y - 116.59) < 2);
    const sampled = vehicles.find((v) => v.driver && Math.hypot(v.x + 108, v.y - 191) > 320);
    actors.update(0, { ...drive.state(), x: sampled.x, y: sampled.y }, level);
    assert.ok(actors.stats().near > 0, 'vehicles visible beyond the pilot bounds');
  }
});

test('five simulated minutes of traffic across the district keep valid actors and camera poses', async (t) => {
  const { city, ground, actors } = await district(t, true);
  const drive = createDrive(city, ground, { x: -113.42937, y: 187.66183, heading: 0.559 }, true);
  drive.setVehicles(actors.vehicles);
  const brake = new Set(['Space']),
    gas = new Set(['KeyW']),
    turn = new Set(['KeyD']);
  const visited = new Set();
  for (let tick = 0; tick < 9000; tick++) {
    const phase = tick % 900;
    if (!phase) drive.reset();
    const input = phase < 52 ? gas : phase < 94 ? turn : phase < 255 ? gas : brake;
    drive.step(1 / 30, input);
    const p = drive.state(),
      level = tick < 4500 ? 1 : 2;
    actors.update(1 / 30, p, level);
    if (tick % 30) continue;
    assert.ok(drive.pose().eye.every(Number.isFinite));
    assert.equal(actors.stats().cars, profiles[level].cars);
    assert.equal(actors.stats().people, profiles[level].people);
    for (const body of actors.vehicles) {
      assert.ok(Number.isFinite(body.x + body.y + body.heading));
      if (body.driver) visited.add(body.driver.edge);
    }
  }
  assert.ok(visited.size > 10);
});

test('hero, street and distant vehicles keep independent slots and share rolling wheels', async () => {
  const { Fleet } = await import('../../src/babylon/fleet.js');
  const { playerModel } = await import('../../src/babylon/vehicle-streams.js');
  const load = async (lod) =>
    playerModel(
      await new Response(await file('models/buceo/sedan-' + lod + '.glb')).arrayBuffer(),
      'sedan',
      true
    );
  const model = await load('street');
  model.detail = await load('player');
  model.far = { paint: model.paint };
  const fleet = new Fleet(model, [0xff0000, 0xffffff, 0xcc0000]);
  assert.ok(model.detail.paint.attributes.position.count > model.paint.attributes.position.count);
  const place = (xs) => {
    xs.forEach((x, i) => fleet.setPose(i, x, 0, 0, 0, { x: 0, y: 0, z: 0 }));
    fleet.commit();
    return fleet.batches.map((b) => b.body.count);
  };
  assert.deepEqual(place([6, 16, 80]), [1, 1, 1]);
  assert.equal(fleet.wheels.count, 8);
  assert.notEqual(fleet.batches[0].plate.array[0], fleet.batches[2].plate.array[0]);
  assert.ok(fleet.wheels.instanceMatrix.array[12] < 10 && fleet.wheels.instanceMatrix.array[76] > 10);
  assert.deepEqual(place([12, 12, 51]), [1, 1, 1]);
  assert.deepEqual(place([14, 8, 46]), [2, 0, 1]);
  assert.equal(fleet.wheels.count, 12);
});

test('Buceo samples automatic density on reset and preserves explicit counts', async (t) => {
  const { actors } = await district(t, true);
  const player = { x: -113.4, y: 187.66, z: 15, heading: 0.559, speed: 0 };
  function check(options, cars, people) {
    actors.update(0, player, 2, options);
    assert.equal(actors.stats().cars, cars);
    assert.equal(actors.stats().people, people);
    for (const car of actors.traffic.cars) {
      assert.equal(car.fleet.drivers[car.slot], car);
      assert.ok(actors.vehicles.includes(car.body));
    }
  }
  check({ hour: 12 }, 100, 200);
  check({ hour: 2 }, 100, 200);
  actors.reset();
  check({ hour: 2 }, 45, 50);
  actors.reset();
  check({ hour: 2, cars: 100, people: 200 }, 100, 200);
  actors.reset();
  check({ hour: 18 }, 100, 200);
});

test('Buceo traffic drives visible reactions without displacing walkers or cars', async (t) => {
  const { actors } = await district(t, true);
  const player = { x: -113.4, y: 187.66, z: 15, heading: 0.559, speed: 0 };
  function observe(time, eye = player) {
    actors.update(time, player, 2, undefined, eye);
    return reactionFrame(actors.traffic);
  }
  function walk(sound) {
    actors.reset();
    observe(0);
    if (sound) honk(actors.traffic);
    for (let i = 0; i < 10; i++) observe(1 / 30);
    const p = reactionFrame(actors.traffic).find((p) => p.id === 0);
    assert.equal(p.reason === 'horn', sound);
    if (sound) assert.ok(p.startle > 0.5);
    return [p.x, p.y, p.travel, ...actors.traffic.cars.map((c) => [c.body.x, c.body.y, c.v])];
  }
  assert.deepEqual(walk(true), walk(false));
  actors.reset();
  let reacted = false;
  for (let i = 0; i < 180; i++) {
    const frame = observe(1 / 30, { x: -105.4, y: 209.95, z: 16.1 });
    if (frame.some((p) => p.actor === 'traffic' && p.startle > 0.1)) reacted = true;
  }
  assert.ok(reacted, 'a moving NPC causes a reflex near the intersection');
});

test('a vehicle aimed across the Rivera sidewalk moves the walker out of its path before arrival', async (t) => {
  const { actors } = await district(t, true);
  const driver = { x: -113.4, y: 187.66, z: 15, heading: 0.559, speed: 0 };
  const read = () => reactionFrame(actors.traffic).find((p) => p.id === 0);
  actors.update(0, driver, 2);
  const { x, y, yaw } = read();
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  // Put the driver's centreline 40 cm ahead of the walker's feet.
  Object.assign(driver, { heading: yaw + Math.PI / 2, speed: 8 });
  let travel = 0;
  for (let i = 0; i <= 45; i++) {
    const distance = 12 - (8 * i) / 30;
    driver.x = x + 0.4 * c + distance * s;
    driver.y = y + 0.4 * s - distance * c;
    actors.update(1 / 30, driver, 2);
    const p = read();
    assert.ok(p.travel >= travel && p.travel - travel < 0.12);
    travel = p.travel;
    if (i >= 36) assert.ok((p.x - x) * c + (p.y - y) * s < -1);
  }
  actors.reset();
  actors.update(0, { ...driver, x: -113.4, y: 187.66, speed: 0 }, 2);
  assert.equal(read().travel, 0);
});

test('Rivera service replaces two seeds, leaves the stop and follows density resets', async (t) => {
  const { actors, scene, instanceBuffers } = await district(t, true);
  const player = { x: -113.4, y: 187.66, z: 15, heading: 0.559, speed: 0 };
  const [diesel, electric] = actors.traffic.buses;
  assert.deepEqual(
    actors.traffic.buses.map((c) => c.model),
    ['diesel', 'electric']
  );
  const observer = { x: 147.58, y: 353.43, z: 20 };
  actors.update(0, player, 0, {}, observer);
  const root = scene.getTransformNodeByName('CUTCSA diesel');
  assert.ok(root.isEnabled());
  assert.equal(actors.stats().cars, 30);
  for (const c of [diesel, electric]) {
    const group = scene.getTransformNodeByName('CUTCSA ' + c.model + ' close');
    for (let door = 1; door <= (c.model === 'diesel' ? 2 : 3); door++) {
      const pair = group.getChildMeshes().filter((m) => m.name === group.name + ' door ' + door);
      assert.equal(pair.length, 2);
      // Mirrored hinges must not invert one pane's lighting.
      for (const surfaces of [pair, pair.map((m) => m.getChildMeshes()[0])]) {
        const normals = surfaces.map((m) => m.getVerticesData('normal')[2]);
        assert.equal(normals[0], normals[1]);
        assert.ok(Math.abs(normals[0]) > 0.99);
      }
    }
    assert.ok(actors.vehicles.includes(c.body));
    assert.equal(c.body.half, 5.98);
    assert.equal(c.edge.rules.name, 'AV GRAL RIVERA');
  }
  const { position: p, rotation: r } = diesel.mesh;
  const c = Math.cos(r.y),
    s = Math.sin(r.y);
  const eye = { x: p.x + 4.69 * c - 0.65 * s, y: -p.z + 4.69 * s + 0.65 * c, z: p.y + 1.89 };
  actors.update(0, player, 0, {}, eye);
  const occupant = scene.getMeshByName('CUTCSA diesel bus-driver');
  const dashboard = scene.getMeshByName('CUTCSA diesel close dashboard');
  assert.ok(dashboard.isEnabled());
  assert.equal(occupant.isEnabled(), false);
  actors.update(0, player, 0, {}, { ...eye, z: eye.z + 2 });
  assert.ok(occupant.isEnabled());
  const triangles = root
    .getChildMeshes()
    .filter((m) => m.isEnabled())
    .reduce((n, m) => n + (m.getTotalIndices() / 3) * (m.thinInstanceCount || 1), 0);
  // NullEngine omits the canvas atlas. Reserve up to 160 triangles for it.
  assert.ok(triangles + 160 < 8000, String(triangles));
  actors.update(0, player, 0, {}, { ...eye, x: eye.x + 36 });
  assert.equal(dashboard.isEnabled(), false);
  actors.update(0, player, 0, {}, observer);
  const start = diesel.s;
  const wheel = root.getChildMeshes(false, (m) => m.hasThinInstances && m.isEnabled())[0];
  assert.equal(wheel.thinInstanceCount, 4);
  const matrices = instanceBuffers.mock.calls.find(
    (call) => call.this === wheel && call.arguments[0] === 'matrix'
  ).arguments[1];
  const before = matrices[0];
  diesel.doors.manual = true;
  diesel.doors.leaves[0].open = true;
  electric.doors.manual = true;
  electric.doors.leaves[2].open = true;
  for (let i = 0; i < 150; i++) actors.update(1 / 30, player, 0, {}, observer);
  assert.equal(diesel.s, start);
  assert.ok(electric.distance > 0);
  assert.equal(electric.doors.leaves[2].travel, 1);
  for (let i = 0; i < 90; i++) actors.update(1 / 30, player, 0, {}, observer);
  assert.ok(diesel.distance > 0);
  assert.equal(diesel.doors.leaves[0].travel, 1);
  assert.notEqual(before, matrices[0]);
  actors.reset();
  actors.update(0, player, 0, { cars: 0 }, observer);
  assert.ok(!root.isEnabled());
  assert.equal(actors.stats().cars, 0);
  actors.reset();
  actors.update(0, player, 0, {}, observer);
  assert.equal(diesel.s, start);
  assert.equal(diesel.distance, 0);
  assert.ok(root.isEnabled());
});

test('Torino player keeps control across traffic ticks, board changes and parking', async (t) => {
  const { actors, ground } = await district(t, true);
  const { traffic, vehicles } = actors;
  const player = { x: -113.4, y: 187.66, z: 15, heading: 0.559, speed: 0 };
  const control = busControl(traffic, { ground, vehicles, graph: traffic.graph });
  const [bus] = traffic.buses;
  const update = (dt) => actors.update(dt, player, 0, {}, { ...bus.body, z: 20 });
  update(0);
  control.key('KeyU');
  for (let i = 0; i < 8; i++) {
    control.key('KeyZ');
    control.key('KeyG');
    assert.doesNotMatch(control.hint(), /ocupado|no disponible/);
    update(0);
  }
  control.key('KeyY');
  assert.equal(bus.service, 0);
  assert.ok(Math.cos(bus.heading) < 0);
  control.key('KeyG');
  assert.ok(Math.cos(bus.heading) > 0);
  const origin = bus.body.x;
  const keys = new Set(['KeyW']);
  for (let i = 0; i < 60; i++) {
    if (i === 5) control.key('Digit2');
    control.step(1 / 30, keys);
    update(1 / 30);
  }
  assert.ok(bus.body.x > origin + 1);
  assert.equal(bus.doors.leaves[1].travel, 1);
  const x = bus.body.x;
  control.key('KeyU');
  update(0.5);
  assert.equal(bus.body.x, x);
  assert.equal(bus.v, 0);
  actors.reset();
  update(0);
  assert.equal(bus.transmission, undefined);
  assert.ok(!control.current());
});

test('Switching to the BYD isolates both buses from automatic traffic and animates the rear door and lights', async (t) => {
  const { actors, ground, scene } = await district(t, true);
  const { traffic, vehicles } = actors;
  const control = busControl(traffic, { ground, vehicles, graph: traffic.graph });
  const [diesel, bus] = traffic.buses;
  const player = { x: -113.4, y: 187.66, z: 15, heading: 0.559, speed: 0 };
  const update = (dt) => actors.update(dt, player, 0, {}, { ...bus.body, z: 20 });
  update(0);
  control.key('KeyU');
  control.key('KeyU');
  assert.equal(control.current(), bus);
  const parked = diesel.body.x;
  function drive(count, key) {
    for (let i = 0; i < count; i++) {
      control.step(1 / 30, new Set([key]));
      update(1 / 30);
    }
  }
  drive(90, 'Space');
  control.key('KeyZ');
  control.key('KeyG');
  assert.doesNotMatch(control.hint(), /ocupado|no disponible|Detenete/);
  const x = bus.body.x;
  control.key('Digit3');
  drive(50, 'KeyW');
  assert.ok(bus.body.x > x + 1);
  assert.equal(bus.doors.leaves[2].travel, 1);
  assert.equal(diesel.body.x, parked);
  const lamp = (name) => scene.getMeshByName('CUTCSA electric bus-' + name).material.emissiveColor.r;
  control.key('KeyQ');
  control.key('KeyL');
  drive(4, 'KeyW');
  assert.ok(lamp('left') > 1 && lamp('right') === 0 && lamp('main') === 0);
  control.key('KeyB');
  control.key('KeyL');
  drive(4, 'KeyW');
  assert.ok(lamp('left') > 1 && lamp('right') > 1 && lamp('main') > 1);
  drive(20, 'Space');
  assert.equal(lamp('reverse'), 0);
  drive(30, 'KeyS');
  assert.ok(bus.v < 0 && lamp('reverse') > 1);
  assert.equal(bus.doors.leaves[2].travel, 1);
  control.key('KeyU');
  const stop = bus.body.x;
  update(0.5);
  assert.equal(bus.body.x, stop);
  assert.equal(bus.v, 0);
  assert.equal(lamp('left'), 0);
  assert.ok(!control.current());
});
