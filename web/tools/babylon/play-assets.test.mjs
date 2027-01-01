import test from 'node:test';
import assert from 'node:assert/strict';
import { playScans } from '../../src/babylon/ground.js';
import { heroBody } from '../../src/babylon/hero.js';

test('only the chosen player body is requested, with the original compressed study path', () => {
  const read = (...args) => args;
  for (const vehicle of ['sedan', 'hatch', 'suv', 'van']) assert.equal(heroBody({ vehicle }, read), null);
  assert.deepEqual(heroBody({ vehicle: 'gt' }, read), ['./models/hero-sedan.glb']);
  assert.deepEqual(heroBody({ vehicle: 'gt', riveraTrial: true }, read), [
    './models/buceo/concept.glb.gz',
    true,
  ]);
  assert.deepEqual(heroBody({ vehicle: 'taxi', riveraTrial: true }, read), ['./models/elysee-taxi.glb']);
});

test('Play fetches each surface scan once per scene, decodes on demand and respects missing layers', async () => {
  const created = [],
    decoded = [];
  const create = (name) => {
    created.push(name);
    return {
      decode() {
        decoded.push(name);
      },
    };
  };
  const layers = ['road', 'mark', 'road', 'promenade', 'beach-path'].map((kind) => ({ kind }));
  const read = playScans(layers, create);
  assert.equal(created.length, 5);
  assert.equal(new Set(created).size, 5);
  assert.ok(!created.some((name) => name.includes('tiles')));
  assert.deepEqual(decoded, []);
  const gravel = 'gravel_concrete_diff_1k.jpg';
  const source = await read(gravel);
  assert.deepEqual(decoded, [gravel]);
  assert.equal(await read(gravel), source);
  assert.equal(created.length, 5);
  const fresh = playScans([{ kind: 'promenade' }], create);
  assert.notEqual(await fresh(gravel), source);
  assert.equal(created.length, 6);
  const pavement = 'concrete_pavement_diff_1k.jpg';
  const block = playScans([{ kind: 'sidewalk' }], create, true);
  assert.equal(created.filter((name) => name === pavement).length, 1);
  await block(pavement);
  assert.equal(decoded.at(-1), pavement);
});

test('failed Play scans are reported when actually used', async () => {
  const read = playScans([{ kind: 'sidewalk' }], () => ({
    async decode() {
      throw Error('missing photo');
    },
  }));
  await assert.rejects(read('concrete_tiles_diff_1k.jpg'), /missing photo/);
});

test('detailed Play preloads only the selected asphalt and pavement resolutions', async () => {
  for (const peak of [false, true]) {
    const created = [];
    const read = playScans(
      [{ kind: 'road' }, { kind: 'mark' }, { kind: 'sidewalk' }],
      (name) => {
        created.push(name);
        return { name, decode() {} };
      },
      true,
      true,
      peak
    );
    const prefix = peak ? 'peak/' : 'film/';
    const size = peak ? '4k.jpg' : '2k.jpg';
    for (const name of [
      prefix + 'asphalt_02_diff_' + size,
      prefix + 'asphalt_02_nor_gl_' + size,
      'film/concrete_pavement_diff_2k.jpg',
    ]) {
      assert.equal(created.filter((file) => file === name).length, 1);
      assert.equal((await read(name)).name, name);
    }
    assert.equal(created.length, 7);
    assert.ok(!created.includes('asphalt_02_diff_1k.jpg'));
  }
});

test('detailed Play skips the disposable sedan shell but keeps GT support and traffic geometry', async (t) => {
  const { readFile } = await import('node:fs/promises');
  const { playerGeometry } = await import('../../src/babylon/district.js');
  const data = await readFile(new URL('../../public/models/buceo/sedan-player.glb', import.meta.url));
  const bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  const saved = globalThis.document;
  t.after(() => {
    if (saved) globalThis.document = saved;
    else delete globalThis.document;
  });
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }),
        putImageData() {},
        fillRect() {},
        fillText() {},
      }),
    }),
  };
  async function build(overrides) {
    const pilot = {
      integral: true,
      stablePlay: true,
      riveraTrial: true,
      riveraDetail: true,
      vehicle: 'gt',
      ...overrides,
    };
    const kinds = new Set();
    const pose = await playerGeometry(
      (k) => kinds.add(k),
      { heightAt: (x) => 15 + x * 0.02 },
      true,
      pilot,
      bytes
    );
    return { pilot, kinds, pose };
  }
  const gt = await build({});
  assert.deepEqual([...gt.kinds], ['contact', 'car-plate']);
  const control = await build({ stablePlay: false });
  assert.deepEqual(gt.pose, control.pose);
  assert.deepEqual(gt.pilot.start, control.pilot.start);
  for (const key of ['paint', 'body', 'glass', 'plate', 'wheel']) {
    const before = control.pilot.detailBody[key].attributes;
    const after = gt.pilot.detailBody[key].attributes;
    assert.deepEqual(after.position.array, before.position.array);
    if (key === 'plate') assert.deepEqual(after.uv.array, before.uv.array);
  }
  for (const overrides of [
    { stablePlay: false },
    { riveraTrial: false, riveraDetail: false },
    { integral: false },
    { vehicle: 'sedan' },
    { vehicle: 'taxi' },
  ]) {
    assert.deepEqual((await build(overrides)).kinds, control.kinds);
  }
  for (const key of ['car-paint', 'wheel', 'cabin', 'seals', 'hub']) assert.ok(control.kinds.has(key));
});
