import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildCarModel, CAR_TYPES } from '../src/carmodels.js';
import { loadCoachwork } from '../src/coachwork.js';
import { MovingFleet, CarFleet } from '../src/cars.js';
import { optimizeParkedCars } from '../src/parked-detail.js';

const files = {
  async loadAsync(path) {
    const source = await readFile(new URL('../public/' + path, import.meta.url));
    return new GLTFLoader().parseAsync(Uint8Array.from(source).buffer, '');
  },
};
const tris = (g) => g.index.count / 3;

for (const type of ['hatch', 'sedan', 'suv', 'van', 'pickup', 'wagon'])
  test(type + ' GLBs fit the existing rolling and parked fleet', async () => {
    const family = await loadCoachwork('models', type, 'test', files);
    const old = buildCarModel(type),
      street = family[type],
      player = family.player;
    assert.ok(street);
    assert.equal(!!player, !['pickup', 'wagon'].includes(type));
    for (const car of [player, street].filter(Boolean)) {
      assert.deepEqual(car.axles, old.axles);
      assert.deepEqual(car.contact.attributes.tyreCenter.array, old.contact.attributes.tyreCenter.array);
      const { wheel, radius } = car.running;
      assert.equal(radius, CAR_TYPES[type].r);
      wheel.computeBoundingBox();
      assert.ok(Math.abs(wheel.boundingBox.min.y + radius) < 1e-5);
      for (const mesh of [car.paint, car.body, car.front, car.rear, car.glass, car.plate, wheel]) {
        for (const attr of Object.values(mesh.attributes)) {
          assert.ok(attr.array.every(Number.isFinite));
          assert.equal(attr.count, mesh.attributes.position.count);
        }
        assert.ok(mesh.index.array.every((i) => i < mesh.attributes.position.count));
        const normal = mesh.attributes.normal;
        for (let i = 0; i < normal.count; i++)
          assert.ok(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < 0.001);
      }
      const total = [car.paint, car.running.chassis, car.front, car.rear, car.glass, car.plate].reduce(
        (n, g) => n + tris(g),
        4 * tris(wheel)
      );
      if (car === player) assert.ok(total >= 40000 && total < 75000, total);
      else assert.ok(total <= 10500, total);
      assert.ok(car.paint.attributes.doorJoints && wheel.attributes.rubberCoord);
      car.paint.computeBoundingBox();
      const box = car.paint.boundingBox;
      assert.ok(box.max.x - box.min.x <= CAR_TYPES[type].L + 0.005);
      assert.ok(Math.abs(box.max.y - CAR_TYPES[type].H) < 0.015);
    }
    assert.equal(tris(street.body), tris(street.running.chassis) + 4 * tris(street.running.wheel));
    street.far = buildCarModel(type, false);
    const parked = optimizeParkedCars({ street }).street;
    assert.deepEqual(parked.axles, street.axles);
    const fleet = new CarFleet(parked, 1, { parked: true });
    assert.equal(fleet.meshes.length, 7);
    const traffic = new MovingFleet(street, [0xff0000, 0xeeeeee]);
    for (const x of [5, 80])
      traffic.setPose(x === 5 ? 0 : 1, x, 0, 0, 0.1, { x: 0, y: 1, z: 0 }, 0, 0, 2, 0.35);
    traffic.commit();
    assert.equal(traffic.wheels.mesh.count, 4);
    assert.ok(traffic.wheels.mesh.instanceMatrix.array.every(Number.isFinite));
    for (const { fleet } of traffic.batches) assert.equal(fleet.paint.count, 1);
  });

test('one failed file leaves the other shapes and the street fallback available', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const paths = [];
  const models = await loadCoachwork('models', 'sedan', 'cache', {
    loadAsync(path) {
      paths.push(path);
      return path.includes('player') ? Promise.reject(Error('Unavailable')) : files.loadAsync(path);
    },
  });
  assert.equal(paths.length, 7);
  assert.ok(paths.every((p) => p.endsWith('?v=cache')));
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(models.player, undefined);
  assert.ok(models.sedan && models.suv && models.hatch);
});

test('a corrupt compressed mesh retries only its raw GLB and keeps all street meshes', async (t) => {
  const previous = globalThis.FLEET_FILES;
  t.after(() => {
    if (previous === undefined) delete globalThis.FLEET_FILES;
    else globalThis.FLEET_FILES = previous;
  });
  globalThis.FLEET_FILES = { 'van-player.glb': 'bad.bin', 'van-street.glb': 'valid.bin' };
  const { gzipSync } = await import('node:zlib');
  const source = await readFile(new URL('../public/models/buceo/van-street.glb', import.meta.url));
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (path) => {
    requests.push(path);
    return new Response(path.endsWith('valid.bin') ? gzipSync(source) : 'corrupt');
  });
  const warn = t.mock.method(console, 'warn', () => {});
  const raw = [],
    parser = new GLTFLoader();
  const fleet = await loadCoachwork('models', 'van', 'review', {
    parseAsync: (...args) => parser.parseAsync(...args),
    loadAsync(path) {
      raw.push(path);
      return files.loadAsync(path);
    },
  });
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(raw.length, 6);
  assert.ok(raw.includes('models/buceo/van-player.glb?v=review'));
  assert.ok(!raw.some((p) => p.includes('van-street')));
  assert.deepEqual(requests.sort(), ['models/buceo/bad.bin', 'models/buceo/valid.bin']);
  assert.ok(fleet.player && fleet.van && fleet.pickup && fleet.wagon);
});
