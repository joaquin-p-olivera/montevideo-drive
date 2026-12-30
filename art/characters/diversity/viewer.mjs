import { carry, loseBalance } from '../../../web/src/babylon/balance.js';
import { sidewalkReview } from './sidewalk-review.mjs';
import { impactStudy } from './impact.mjs';
import { motionStudy } from './motion.mjs';
import {
  Engine,
  Scene,
  Vector3 as V,
  Color4,
  Color3,
  MeshBuilder,
  StandardMaterial,
  FreeCamera,
  DirectionalLight,
  HemisphericLight,
  ShadowGenerator,
  ImportMeshAsync,
} from '@babylonjs/core';
import { restingRicardo } from '../../../web/src/babylon/rest.js';
import { socialRig } from '../../../web/src/babylon/social.js';
import { catalog } from '../../../web/src/babylon/cast.js';
import { loadCivilian } from '../../../web/src/babylon/civilian.js';
const canvas = globalThis.document.querySelector('canvas');
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
scene.clearColor = new Color4(0.84, 0.84, 0.81, 1);
const camera = new FreeCamera('cine', new V(4, 1.2, 1), scene);
camera.minZ = 0.08;
camera.fov = 0.6;
const sun = new DirectionalLight('sun', new V(-0.55, -1, -0.4), scene);
sun.intensity = 2.15;
const sky = new HemisphericLight('ambient', new V(0.3, 1, 0.35), scene);
sky.groundColor.set(0.55, 0.51, 0.49);
sky.intensity = 1.28;
const shadow = new ShadowGenerator(1024, sun);
shadow.usePercentageCloserFiltering = true;
shadow.bias = 0.0003;
shadow.normalBias = 0.012;
sun.position.set(4, 8, 3);
sun.shadowMinZ = 0.1;
sun.shadowMaxZ = 25;
function slab(color, x, y, z, width, height, depth) {
  const m = MeshBuilder.CreateBox('suelo', { width, height, depth }, scene);
  m.material = new StandardMaterial('base', scene);
  m.material.diffuseColor = Color3.FromHexString(color);
  m.material.diffuseColor.scaleInPlace(0.4);
  m.material.specularColor.set(0, 0, 0);
  m.receiveShadows = true;
  m.position.set(x, y, z);
}
globalThis.start = async (page, street) => {
  canvas.width = street ? 896 : 384;
  canvas.height = street ? 504 : 576;
  if (street) {
    for (const [i, shop] of ['books', 'coffee', 'books', 'coffee', 'books'].entries()) {
      const model = await ImportMeshAsync('./babylon/diversity/' + shop + '-0.glb', scene);
      model.meshes[0].position.set((i - 2) * 5.4, 0, -2.7);
    }
    slab('#858279', 0, -0.12, 0, 32, 0.2, 5.9);
    for (let i = -22; i <= 22; i++)
      for (let j = -3; j < 4; j++)
        slab(i % 3 ? '#b6ad9d' : '#b0a997', i * 0.75, -0.02, j * 0.75, 0.742, 0.04, 0.741);
    slab('#99948c', 0, -0.09, 2.76, 32, 0.18, 0.26);
    slab('#525355', 0, -0.24, 6, 32, 0.16, 6.3);
  } else slab('#bdbcb6', 0, -0.05, 0, 80, 0.1, 80);
  if (street === 'urban') return sidewalkReview(canvas, scene, camera, shadow);
  if (street === 'rest') {
    const rest = await restingRicardo(scene);
    shadow.addShadowCaster(rest.root, true);
    globalThis.sample = (_, t) => {
      rest.sample(t);
      camera.position.set(-1.55 + (2.25 * t) / 6, 1.18 + 0.49 * Math.sin((Math.PI * t) / 6), 2.26);
      camera.setTarget(new V(-0.04, 0.32, 0));
      scene.render();
      return canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
    };
    await scene.whenReadyAsync();
    globalThis.sample(0, 0);
    await scene.whenReadyAsync();
    return;
  }
  const get = await catalog(scene);
  const actors = await Promise.all(
    Array.from({ length: 8 }, async (_, i) => {
      const p = await loadCivilian(scene, 'commuter', null, await get(page * 8 + i));
      shadow.addShadowCaster(p.mesh, true);
      return p;
    })
  );
  if (street === 'balance' || street === 'ragdoll') {
    // Isolate the two directions that cannot be reliably forced on a live route.
    canvas.width = 1920;
    canvas.height = 1080;
    const ground = () => 0;
    const walkers = [
      { travel: 0, speed: 0 },
      { travel: 0, speed: 0 },
    ];
    const tests = [0, -Math.PI / 2].map((yaw, i) =>
      loseBalance(
        {
          x: i ? 0.67 : -0.67,
          y: 0,
          pushX: i ? 1 : -1,
          pushY: 0,
          strength: 5.1,
          side: 1,
        },
        yaw,
        { floorAt: ground, canStand: () => true }
      )
    );
    for (const a of actors.slice(2)) a.mesh.setEnabled(false);
    camera.position.set(0, 1.78, 4.85);
    camera.setTarget(new V(0, 0.86, 0));
    const motors = street === 'ragdoll' ? tests.map((r, i) => actors[i].motors(r)) : [];
    globalThis.balanceShot = (t) => {
      tests.forEach((r, i) => {
        const a = actors[i];
        r.age = Math.max(0, t - 0.55);
        a.mesh.rotation.y = i ? -Math.PI / 2 : 0;
        a.mesh.position.set(r.x + carry(r) * r.dx, 0, -carry(r) * r.dy);
        a.move(t, true, !t, walkers[i], null, ground);
        const motor = motors[i];
        motor?.begin(r.age);
        a.balance(r, ground, false, motor);
        motor?.finish({ supportHeight: ground });
      });
      scene.render();
      return canvas.toDataURL('image/jpeg', 0.96).split(',')[1];
    };
    await scene.whenReadyAsync();
    globalThis.balanceShot(0);
    await scene.whenReadyAsync();
    return;
  }
  if (street === 'impact') {
    await impactStudy(canvas, scene, camera, actors, shadow);
    await scene.whenReadyAsync();
    return;
  }
  if (street === 'v5') {
    motionStudy(canvas, scene, camera, actors, shadow);
    await scene.whenReadyAsync();
    globalThis.motion('giro', 0, false);
    await scene.whenReadyAsync();
    return;
  }
  globalThis.sample = (index, t, angle = 0.32) => {
    for (const [i, a] of actors.entries()) {
      a.mesh.setEnabled(street || i === index);
      if (!a.mesh.isEnabled()) continue;
      const dir = i % 2 ? 1 : -1;
      const travel = t * a.entry.speed;
      a.mesh.position.set(
        street ? (Math.floor(i / 2) - 1.5) * 2.5 + dir * (t - 3.75) * a.entry.speed : 0,
        0,
        street ? (i % 2 ? 1.29 : -0.45) : 0
      );
      a.mesh.rotation.y = street && dir < 0 ? Math.PI : 0;
      a.animate(t, false, true, { travel: travel + i * 0.167 });
    }
    const cx = street ? 1.4 * Math.sin(t * 0.84) : 0;
    camera.position.set(
      street ? cx + 2.9 - t * 0.6 : 3.54 * Math.cos(angle),
      street ? 1.59 : 1.15,
      street ? 6.65 : 3.54 * Math.sin(angle)
    );
    camera.setTarget(new V(cx, 0.94, 0));
    scene.render();
    return canvas.toDataURL('image/jpeg', 0.94).split(',')[1];
  };
  globalThis.review = (index, time, angle, distance) => {
    const a = actors[index];
    for (const actor of actors) actor.mesh.setEnabled(actor === a);
    const travel = time * a.entry.speed;
    const x = street ? travel - 1.35 : 0;
    a.mesh.position.set(x, 0, 0);
    a.mesh.rotation.y = 0;
    a.animate(time, false, true, { travel: travel + index * 0.167 });
    camera.position.set(x + distance * Math.cos(angle), 1.57, distance * Math.sin(angle));
    camera.setTarget(new V(x, a.entry.height - 0.358 - 0.12 * (distance - 1.59), 0));
    scene.render();
    return canvas.toDataURL('image/jpeg', 0.94).split(',')[1];
  };
  const rigs = actors.map((a) => socialRig(a, a.motionKey));
  globalThis.compare = (index, t, portrait) => {
    if (canvas.width !== 480) {
      canvas.width = 480;
      canvas.height = 576;
    }
    const a = actors[index];
    for (const actor of actors) actor.mesh.setEnabled(actor === a);
    const travel = t * a.entry.speed;
    const x = portrait ? 0 : travel - 2.45;
    a.mesh.position.set(x, 0, 0);
    a.mesh.rotation.y = 0;
    if (portrait) {
      const rig = rigs[index];
      rig.listen(t);
      const voice = Math.sin(Math.PI * Math.max(0, Math.min(1, (t - 0.6) / 2.8)));
      rig.talk(t, voice * 0.86, voice * 0.05 * Math.sin(t * 5));
      const angle = 0.72 - 0.29 * t;
      camera.position.set(0.08 + 0.578 * Math.cos(angle), a.entry.height - 0.09, 0.578 * Math.sin(angle));
      camera.setTarget(new V(0.053, a.entry.height - 0.16, 0));
    } else {
      const angle = 0.32 + t * 0.31;
      camera.position.set(x + 3.62 * Math.cos(angle), 1.3, 3.62 * Math.sin(angle));
      camera.setTarget(new V(x, 0.93, 0));
    }
    scene.render();
    return canvas.toDataURL('image/jpeg', 0.96).split(',')[1];
  };
  // Fixed wide framing keeps all eight bodies on screen at every forced LOD.
  globalThis.measure = async () => {
    canvas.width = 896;
    canvas.height = 504;
    camera.position.set(0, 1.2, 6.7);
    camera.setTarget(new V(0, 1, 0));
    actors.forEach((a, i) => {
      a.mesh.setEnabled(true);
      a.mesh.position.set((i - 3.5) * 0.78, 0, 0);
      a.mesh.rotation.y = -1.2;
      a.animate(0.32, false, true, { travel: 0.32 * a.entry.speed + i * 0.167 });
    });
    const stats = [];
    for (const lod of [0, 1, 2]) {
      for (const a of actors) a.detail(0, lod);
      const draws = [];
      for (const enabled of [false, true]) {
        scene.shadowsEnabled = enabled;
        scene.render();
        await scene.whenReadyAsync();
        scene.render();
        engine._drawCalls.fetchNewFrame();
        scene.render();
        draws.push(engine._drawCalls.current);
      }
      stats.push({
        lod,
        draws,
        body: actors.reduce((n, p) => n + p.stats().triangles, 0),
        props: actors
          .flatMap((p) => p.accessories)
          .reduce((n, m) => n + (m.isEnabled() ? m.getTotalIndices() / 3 : 0), 0),
      });
    }
    return stats;
  };
  await scene.whenReadyAsync();
  globalThis.sample(0, 0);
  await scene.whenReadyAsync();
  return actors.map((a) => a.entry.name);
};
