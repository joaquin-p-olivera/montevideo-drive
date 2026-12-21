import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import * as THREE from 'three';
import { facades17 } from '../src/corridor/facades17.js';
import { createStream } from '../src/corridor/stream.mjs';

async function setup(t) {
  const maps = [];
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async (name) => {
    const map = new THREE.Texture({ width: 1024, height: 1024 });
    map.name = name;
    maps.push(map);
    return map;
  });
  const renderer = { capabilities: { getMaxAnisotropy: () => 4 } };
  const route = { points: [[20, 12]] };
  const facades = await facades17({ renderer, route });
  t.after(() => facades.dispose());
  return { facades, maps };
}

test('corridor packs stable frontage parameters while preserving collision data', async (t) => {
  const { facades, maps } = await setup(t);
  const g = new THREE.BoxGeometry(8, 9, 10).translate(10, 16, -12);
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial());
  mesh.name = 'mvd-deadbeef';
  const pos = g.attributes.position.array.slice(),
    indices = g.index.array.slice();
  const tile = { origin: [0, 0, 0] };
  facades.style(mesh, { tile, layer: 'streets' });
  assert.equal(g.attributes.aInfo, undefined);
  facades.style(mesh, { tile, layer: 'buildings' });
  assert.deepEqual(g.index.array, indices);
  assert.deepEqual(g.attributes.position.array, pos);
  const info = g.attributes.aInfo;
  assert.equal(info.array.byteLength, 8 * g.attributes.position.count);
  assert.deepEqual([...info.array.slice(0, 4)], [16384 + 1150, 900, 0xeef, 32768]);
  const material = mesh.material;
  assert.equal(material.userData.corridorGlass, 'facadeWin');
  assert.ok(mesh.castShadow && mesh.receiveShadow);
  assert.equal(material.map.colorSpace, THREE.SRGBColorSpace);
  assert.equal(material.uniforms.uBrickNor.value.colorSpace, THREE.NoColorSpace);
  assert.equal(maps.length, 4);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /float reveal\(/);
  assert.match(shader.fragmentShader, /vec3 roomColor\(/);
  assert.match(shader.fragmentShader, /float dampFinish\(/);
  assert.match(shader.fragmentShader, /if \(!isFacade\)/);
  assert.equal(shader.uniforms.uPlasterNor.value.name, 'clay_plaster_nor_1k.jpg');
});

test('real textured batches filter dependencies and release shared textures once', async (t) => {
  const { facades, maps } = await setup(t);
  const released = [];
  for (const map of maps) map.addEventListener('dispose', () => released.push(map));
  const url = new URL('../public/corredor/world.json', import.meta.url);
  const catalog = JSON.parse(await readFile(url));
  const tile = catalog.tiles.find((t) => t.id === 'x-26_y1');
  t.mock.method(
    globalThis,
    'fetch',
    async (path, { signal }) => new Response(await readFile(path, { signal }))
  );
  const scene = new THREE.Scene();
  const stream = createStream({
    catalog,
    url,
    scene,
    origin: tile.origin,
    ultra: true,
    options: { radius: 0 },
    onAttach: facades.style,
  });
  t.after(() => stream.close());
  const move = async (t) => {
    stream.update(t.origin[0] + 128, t.origin[1] + 128);
    for (let i = 0; i < 500 && stream.snapshot().pending.length; i++) await setTimeout(10);
    const state = stream.snapshot();
    assert.deepEqual(state.errors, {});
    assert.equal(state.ready, true);
    assert.equal(state.memory.textures, 4);
  };
  await move(tile);
  const dep = tile.buildingDependencies[0];
  const root = scene.getObjectByName(dep.tile + '/buildings');
  const source = root.children.find((n) => n.isGroup),
    batch = root.children.find((n) => n.isMesh);
  assert.ok(batch.material.map);
  assert.equal(source.visible, false);
  assert.equal(batch.geometry.attributes.aInfo.count, batch.geometry.attributes.position.count);
  const count = (nodes) => nodes.reduce((n, m) => n + m.geometry.index.count, 0);
  assert.equal(
    batch.geometry.drawRange.count,
    count(source.children.filter((n) => dep.ids.includes(n.name)))
  );
  await move(catalog.tiles.find((t) => t.id === dep.tile));
  assert.equal(batch.geometry.drawRange.count, count(source.children));
  assert.equal(released.length, 0);
  await stream.close();
  facades.dispose();
  assert.equal(released.length, 4);
  assert.equal(new Set(released).size, 4);
  assert.equal(stream.snapshot().memory.bytes, 0);
});
