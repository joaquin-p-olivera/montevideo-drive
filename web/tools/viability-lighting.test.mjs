import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { lighting } from '../src/viability/lighting.js';

async function setup() {
  const renderer = {
    daylight(size) {
      this.resolution = size;
    },
  };
  const camera = new Geo.View();
  const scene = new Geo.Assembly();

  function mesh(name) {
    const m = new Geo.Part(Geo.quad(8, 8).rotateX(-Math.PI / 2), new Geo.Finish());
    m.name = name;
    scene.add(m);
    return m;
  }
  const wall = mesh('wall'),
    road = mesh('road'),
    sidewalk = mesh('sidewalk');
  const props = { trees: [[2.25, 2.25]] };
  const city = {
    size: [8, 8],
    buildings: [[0]],
    arrays: {
      curb_pos: [-3, -2.25, 0, 3, -2.25, 0, 3, -2.25, 0.15, -3, -2.25, 0.15],
      wall_bld: [0, 0, 0, 0, 0, 0],
      wall_pos: [-2.25, 0, 0, -2.25, 3, 0, -2.25, 3, 3, 0, 0, 4, 0, 3, 4, 0, 3, 8],
    },
  };
  const stage = await lighting({ scene, city, props, camera, renderer });
  return { renderer, camera, wall, road, sidewalk, stage };
}

test('D applies shared ground contacts at curbs, ground walls and tree roots using separate north-facing UVs', async () => {
  const { wall, road, sidewalk, stage } = await setup();
  const ao = road.material.aoMap;
  assert.equal(ao, sidewalk.material.aoMap);
  assert.equal(wall.material.aoMap, null);
  assert.equal(ao.channel, 1);
  assert.deepEqual([...road.geometry.attributes.uv1.array], [...road.geometry.attributes.uv.array]);
  assert.notEqual(road.geometry.attributes.uv1, road.geometry.attributes.uv);
  const at = (x, y) => ao.image.data[Math.floor((y + 4) * 2) * 16 + Math.floor((x + 4) * 2)];
  assert.ok(at(2.25, 2.25) < 100);
  assert.ok(at(-2.25, 1.25) < 100);
  assert.ok(at(0.25, -2.25) < 130);
  assert.equal(at(0.25, 1.25), 255); // upper storey leaves no false ground contact
  let disposed = 0;
  ao.addEventListener('dispose', () => disposed++);
  stage.dispose();
  assert.equal(disposed, 1);
});

test('D enables a 2048 shadow map for casters and ground receivers', async () => {
  const { renderer, wall, road } = await setup();
  assert.equal(renderer.resolution, 2048);
  assert.ok(wall.castShadow && wall.receiveShadow && road.receiveShadow && !road.castShadow);
});
