import { Vector3 } from '@babylonjs/core';
import { streetLife } from './street-life.js';

// One surveyed site on Rivera. Keep the original batches if either rig or
// the survey is absent. The renderer reads these source matrices on select.
export function installStreet(scene, { instances, props, wardrobe }) {
  const { commuter, resident } = wardrobe;
  if (commuter.entry?.key !== 'm05' || resident.entry?.key !== 'fb1') return null;
  const index = props.containers.findIndex(([x, y]) => Math.hypot(x + 115.11, y - 198.73) < 0.1);
  const batches = instances.filter((m) => m.name === 'street-containers');
  if (index < 0 || batches.length !== 2 || batches.some((m) => m.count !== props.containers.length))
    return null;
  const [x, y, z, heading] = props.containers[index];
  const curb = 0.09;
  const life = streetLife(scene, commuter, resident, { curb, passSide: -1 });
  // Pavement rises along the local Z axis, about 5 cm per metre.
  life.root.position.set(x + 116, z - 15 + curb, 188 - y);
  life.root.rotation.set(-0.05, heading, 0);
  // J inspection cameras are computed relative to each actor's parent.
  // Convert them back to the game frame, including the sidewalk slope.
  const toWorld = (point) =>
    Vector3.TransformCoordinates(Vector3.FromArray(point), life.root.computeWorldMatrix(true)).asArray();
  for (const actor of [commuter, resident]) {
    const localCamera = actor.camera;
    actor.camera = (mode) => {
      const shot = localCamera(mode);
      return shot ? { ...shot, eye: toWorld(shot.eye), aim: toWorld(shot.aim) } : null;
    };
  }
  for (const m of batches) {
    const last = (m.count - 1) * 16;
    m.instanceMatrix.array.copyWithin(index * 16, last, last + 16);
    m.count--;
  }
  let start,
    previous,
    visits = 0,
    settled = false;
  function update(observer, time, level) {
    const distance = Math.hypot(observer.x - x, observer.y - y);
    if (previous > time) {
      start = undefined;
      visits = 0;
    }
    previous = time;
    if (distance > 42) start = undefined;
    if (start === undefined && level > 0 && distance < 28) {
      start = time;
      visits++;
    }
    const elapsed = start === undefined ? 0 : time - start;
    const visible = start !== undefined && level > 0 && elapsed < 35;
    life.root.setEnabled(distance < 115);
    commuter.mesh.setEnabled(visible);
    resident.mesh.setEnabled(visible);
    // The container stays in place. Leave one settled bag until the visitor
    // leaves the block, and alternate acceptance and refusal on return.
    if (visible) {
      life.sample(elapsed, distance, visits % 2 === 1);
      settled = false;
    } else {
      life.props.lid.rotation.x = 0;
      life.props.coin.setEnabled(false);
      if (elapsed >= 35 && !settled) life.sample(35, distance);
      settled = elapsed >= 35;
      life.props.bag.setEnabled(settled);
      for (const item of life.props.litter) item.setEnabled(settled);
    }
  }
  return { ...life, update };
}
