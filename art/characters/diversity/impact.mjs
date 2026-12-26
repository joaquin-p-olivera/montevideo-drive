import { Vector3 as V, ImportMeshAsync, Color3 } from '@babylonjs/core';
import { impacts, witness } from '../../../web/src/babylon/impact.js';

export async function impactStudy(canvas, scene, camera, actors, shadow) {
  canvas.width = 736;
  canvas.height = 414;
  shadow.usePercentageCloserFiltering = false;
  shadow.getShadowMap().resize(512);
  const { meshes } = await ImportMeshAsync('./car.glb', scene);
  const van = meshes[0],
    wheel = meshes.find((m) => m.name === 'wheel');
  const paint = meshes.find((m) => m.name === 'paint');
  paint.material.albedoColor = new Color3(0.24, 0.42, 0.58);
  const wheels = [];
  for (const x of [-1.29, 1.28])
    for (const z of [-0.84, 0.84]) {
      const part = wheel.clone('tire');
      part.position.set(x, 0.305, z);
      wheels.push(part);
    }
  wheel.setEnabled(false);
  shadow.addShadowCaster(van, true);
  const ground = (_, z) => (z > 2.89 ? -0.16 : 0);
  let walkers, frame;
  globalThis.shot = (mode, index) => {
    const group = mode === 3;
    const take = group ? Math.floor(index / 200) : mode;
    const t = (group ? index % 200 : index) / 20;
    const speed = [1.65, 4.2, 8.33][take];
    const z = [3.95, 4.3, 3.62][take];
    const after = t - 1.45;
    const stop = 0.26;
    const dx =
      after < 0 ? after * speed : speed * (after < stop ? after * (1 - (0.5 * after) / stop) : stop * 0.5);
    const back = Math.min(1, Math.max(0, (after - 1.2) / 1.6));
    const x = -2.17 + dx - 2 * back * back * (3 - 2 * back);
    van.position.set(x, -0.16, 4.42);
    for (const part of wheels) ((part.rotationQuaternion = null), (part.rotation.z = -x / 0.305));
    const vehicle = { x, y: -4.42, half: 2, width: 0.91, heading: 0 };
    const traffic = { cars: [{ v: speed * Math.max(0, 1 - Math.max(after, 0) / stop), body: vehicle }] };
    const ids = [
      [1, 2, 5, 6],
      [0, 3, 4, 7],
      [5, 1, 6, 2],
    ][take];
    if (!t) {
      walkers = actors.map(() => ({ travel: 0, speed: 1.1 }));
      frame = actors.map(() => ({ vx: 0, vy: 0, turn: 0, lean: 0, startle: 0 }));
      for (const a of actors) a.mesh.setEnabled(false);
    }
    const visible = ids.slice(0, group ? 4 : 1);
    for (const [j, id] of visible.entries()) {
      const p = frame[id],
        a = actors[id],
        w = walkers[id];
      const travel =
        j === 0
          ? Math.min(t, 1.18) + Math.max(0, t - (take ? 7 : 3.6))
          : j === 3
            ? t
            : Math.min(t, 1.9) + Math.max(0, t - 5.9);
      const yaw = [-Math.PI / 2, 0, Math.PI, 0][j];
      w.travel = travel * w.speed;
      p.x = [0, -3.5 + w.travel, 4.85 - w.travel, -6 + w.travel][j];
      p.y = -[z - 1.18 * 1.1 + w.travel, 2.04, 1.53, 0.32][j];
      p.yaw = yaw;
      p.priority = 0;
      p.kind = null;
      a.mesh.setEnabled(true);
      a.mesh.position.set(p.x, ground(p.x, -p.y), -p.y);
      a.mesh.rotation.y = yaw;
    }
    const active = visible.map((i) => frame[i]);
    impacts(active, null, traffic, t, 0.05);
    for (const id of visible) {
      const a = actors[id],
        w = walkers[id],
        p = frame[id];
      witness(p, active, t);
      p.turn += ((p.kind ? p.direction : 0) - p.turn) * 0.19;
      p.startle += ((p.kind ? 0.56 : 0) - p.startle) * 0.24;
      a.move(t, w.travel === w.prev, t === 0, w, p, ground);
      w.prev = w.travel;
      a.fall(
        t,
        p.hit,
        ground,
        [],
        [{ x, z: 4.42, base: -0.16, half: 2, width: 0.91, heading: 0, height: 0.84 }]
      );
    }
    const hip = actors[ids[0]].assets.transformNodes
      .find((m) => m.name === 'Bip01 Pelvis')
      .computeWorldMatrix(true)
      .getTranslation();
    if (group) {
      camera.position.set(4 + Math.sin(0.4 * t), 3.1, 11.6);
      camera.setTarget(new V(0.45, 0.71, 3.18));
    } else {
      camera.position.set(hip.x + 2.75, 1.36 + hip.y * 0.46, hip.z + 3.55);
      camera.setTarget(new V(hip.x - 0.25, Math.max(0.36, hip.y), hip.z));
    }
    scene.render();
    return [canvas.toDataURL('image/jpeg', 0.93).split(',')[1], hip.asArray(), active[0].hit?.speed];
  };
}
