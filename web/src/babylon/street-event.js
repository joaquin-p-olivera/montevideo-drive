import { Vector3 } from '@babylonjs/core';
import { dialogue } from './conflict-dialogue.js';
import { confrontation, outcome } from './conflict.js';
import { streetLife } from './street-life.js';

// One surveyed site on Rivera. Keep the original batches if either rig or
// the survey is absent. The renderer reads these source matrices on select.
export function installStreet(scene, { instances, props, wardrobe, blockSites }, conflict) {
  const { commuter, resident } = wardrobe;
  if (conflict && (!commuter.entry || !resident.entry)) return null;
  if (!conflict && (commuter.entry?.key !== 'm05' || resident.entry?.key !== 'fb1')) return null;
  const index = props.containers.findIndex(([x, y]) => Math.hypot(x + 115.11, y - 198.73) < 0.1);
  const batches = instances.filter((m) => m.name === 'street-containers');
  if (index < 0) return null;
  const [x, y, z, heading] = props.containers[index];
  // Showcase stages static bins before wardrobe installation. Claim this
  // one placement only after constructing its working lid and actors.
  const fitted = blockSites?.find((site) => site.family === 'bins' && site.x === x && site.y === y);
  if (!fitted && (batches.length !== 2 || batches.some((m) => m.count !== props.containers.length)))
    return null;
  const curb = 0.09;
  const life = streetLife(scene, commuter, resident, { curb, passSide: -1 });
  const event = conflict ? confrontation(life, commuter, resident, ...conflict.extras) : null;
  const participants = event?.people ?? [commuter, resident];
  const names = event && {
    first: commuter.entry.name,
    second: resident.entry.name,
    helper: conflict.extras[0].entry.name,
  };
  const duration = event ? 30 : 35;
  let choice;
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
  if (fitted) blockSites.splice(blockSites.indexOf(fitted), 1);
  else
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
      if (event) {
        // The review defaults to the complete escalation. Natural mode
        // uses one reproducible draw per visit, never one per frame.
        const draw = (visits * 0.61803398875) % 1;
        choice =
          conflict.variant === 'natural'
            ? outcome(draw, conflict.profile)
            : conflict.variant === 'discusion'
              ? 'argue'
              : conflict.variant === 'salida'
                ? 'leave'
                : 'fight';
      }
    }
    const elapsed = start === undefined ? 0 : time - start;
    const visible = start !== undefined && level > 0 && elapsed < duration;
    if (conflict?.report) {
      names.helper = level === 2 ? conflict.extras[0].entry.name : null;
      conflict.report(visible && distance < 22 ? dialogue(elapsed, choice, names) : '');
    }
    life.root.setEnabled(distance < 115);
    if (!visible || !event) for (const person of participants) person.mesh.setEnabled(visible);
    // The container stays in place. Leave one settled bag until the visitor
    // leaves the block, and alternate acceptance and refusal on return.
    if (visible) {
      if (event) event.sample(elapsed, distance, choice, level === 2);
      else life.sample(elapsed, distance, visits % 2 === 1);
      settled = false;
    } else {
      life.props.lid.rotation.x = 0;
      life.props.coin.setEnabled(false);
      if (elapsed >= duration && !settled) life.sample(35, distance);
      settled = elapsed >= duration;
      life.props.bag.setEnabled(settled);
      for (const item of life.props.litter) item.setEnabled(settled);
    }
  }
  return { ...life, update, active: () => participants.filter((person) => person.mesh.isEnabled()).length };
}
