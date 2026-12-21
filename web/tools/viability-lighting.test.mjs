import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { lighting } from '../src/viability/lighting.js';

async function setup() {
  const renderer = { shadowMap: {} };
  const camera = new THREE.PerspectiveCamera();
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight();
  sun.position.set(5, 8, 2);
  scene.add(sun, new THREE.HemisphereLight());
  function mesh(name) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial()
    );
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
  return { renderer, camera, sun, wall, road, sidewalk, stage };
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

test('D keeps one moving PCF shadow aligned with light texels, independent of clock history', async () => {
  const { renderer, camera, sun, wall, road, stage } = await setup();
  assert.equal(renderer.shadowMap.enabled, true);
  assert.equal(renderer.shadowMap.type, THREE.PCFShadowMap);
  assert.ok(wall.castShadow && wall.receiveShadow && road.receiveShadow && !road.castShadow);
  assert.ok(sun.castShadow && sun.target.parent);
  const dir = sun.position.clone().sub(sun.target.position).normalize();
  const right = new THREE.Vector3().crossVectors(sun.up, dir).normalize();
  const up = new THREE.Vector3().crossVectors(dir, right);
  const origin = sun.target.position.clone();
  camera.position.set(-137.54, 16.3, -200.21);
  stage.update(14);
  assert.ok(sun.target.position.distanceTo(origin) > 200);
  const texel = (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.x;
  for (const axis of [right, up]) {
    const index = sun.target.position.dot(axis) / texel;
    assert.ok(Math.abs(index - Math.round(index)) < 1e-9);
  }
  camera.position.setScalar(0);
  stage.update(0);
  assert.deepEqual(sun.target.position, origin);
  stage.dispose();
});
