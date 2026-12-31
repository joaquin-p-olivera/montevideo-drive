import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, NullEngine, Vector3, FreeCamera, Plane, PBRMaterial, Matrix } from '@babylonjs/core';
import { streaming } from '../../src/babylon/streaming.js';
import { rainfall } from '../../src/babylon/rain.js';
import { shopMirror } from '../../src/babylon/shop-mirror.js';
import { weatherTransition } from '../../src/babylon/weather-transition.js';

test('inactive mirrors release their last sector and repopulate on return', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const eye = new FreeCamera('eye', new Vector3(0, 1, 6), scene);
  eye.setTarget(new Vector3(0, 1, 0));
  scene.setTransformMatrix(Matrix.Identity(), Matrix.Identity());
  const pilot = {
    stablePlay: true,
    integral: true,
    rig: { floor: new Plane(0, 1, 0, 0) },
    shopOpenings: [{ position: [-116, 16, -188], width: 4, angle: 0 }],
  };
  const rain = rainfall(scene, [], [0, 0, 0], [0, 1, 0], null, pilot);
  const weather = weatherTransition();
  const road = pilot.mirror;
  shopMirror(scene, pilot, new PBRMaterial('glass', scene), () => true);
  const materials = new Map([['wall', new PBRMaterial('wall', scene)]]);
  const tile = (x) => ({
    materials,
    g: {
      kind: 'wall',
      positions: Float32Array.of(x, 0, 0.5, x + 0.3, 0, 0.5, x, 0.5, 0.5),
      indices: Uint32Array.of(0, 1, 2),
      normals: new Float32Array(9),
      uv: new Float32Array(6),
      colors: new Float32Array(12),
    },
  });
  const shadow = { renderList: [] };
  const view = streaming(scene, [tile(0), tile(500)], { getShadowMap: () => shadow }, road, {
    smoothUploads: true,
  });
  function move(x) {
    eye.position.x = x;
    view.select(eye.position, 0);
    view.prefetch();
    scene.onBeforeRenderObservable.notifyObservers(scene);
  }
  function clip(target) {
    scene.clipPlane = target.mirrorPlane;
    const list = target.getCustomRenderList(0, target.renderList, target.renderList.length);
    scene.clipPlane = null;
    return list;
  }
  const textures = scene.textures.slice();
  for (let i = 0; i < 8; i++) {
    weather.select({ wet: true }, false);
    rain(weather.current.wet, true);
    move(0);
    const wall = scene.getMeshByName('wall');
    const [shop] = scene.customRenderTargets;
    const pavement = clip(road),
      glass = clip(shop);
    for (const list of [road.renderList, shop.renderList, pavement, glass]) {
      assert.equal(list.length, 1);
      assert.equal(list[0], wall);
    }
    weather.select({ wet: false });
    for (const remaining of [0.5, 0]) {
      weather.advance(0.8);
      rain(weather.current.wet, true);
      assert.equal(pavement.length, remaining ? 1 : 0);
      assert.equal(glass[0], wall);
      assert.equal(road.renderList[0], wall);
    }
    // Leave the aperture, then return without changing the source list.
    eye.position.x = 20;
    scene.onBeforeRenderObservable.notifyObservers(scene);
    assert.equal(shop.renderList.length, 0);
    assert.equal(glass.length, 0);
    eye.position.x = 0;
    scene.onBeforeRenderObservable.notifyObservers(scene);
    assert.equal(clip(shop)[0], wall);
    move(500);
    assert.ok(wall.isDisposed());
    assert.equal(scene.customRenderTargets.length, 0);
    assert.equal(shop.renderList.length, 0);
    assert.equal(glass.length, 0);
    assert.equal(scene.geometries.length, 1);
    assert.equal(scene.meshes.length, 1);
    assert.deepEqual(scene.textures, textures);
  }
});
