// Both outfits in art/characters/v2 use the 80-joint Buceo commuter rig,
// including its +Z bind direction and 139-frame gaze cycle.
import { loadCivilian, strideMetres } from './civilian.js';
import { pedestrianHeight, walkPhase } from '../walk-cycle.mjs';

const bodyScale = pedestrianHeight / 1.8095901;
export const p3dStride = strideMetres * bodyScale;
const cycle = (n) => n - Math.floor(n);

export function p3dMotion(pose) {
  let previous, travel, standing;
  return (time, idle, changed, person) => {
    const dt = time - previous;
    const reset = changed || previous === undefined || dt < 0 || dt > 0.5 || person.travel < travel;
    // The feet pass close together twice per step. Actual travel is a
    // better stopping signal than foot separation once we have two poses.
    if (reset) standing = Number(idle);
    else if (dt > 0) {
      const target = Number(person.travel === travel);
      standing += Math.max(-dt * 6, Math.min(dt * 6, target - standing));
    }
    const phase = cycle(walkPhase(person, p3dStride) / (2 * Math.PI));
    pose('walk', phase, 'wait', cycle((time * 30) / 139), standing);
    previous = time;
    travel = person.travel;
  };
}

// Called by loadPeople in place of its normal close-range loader. Keep the
// two existing slots, their visibility rules and inspection cameras.
export async function loadP3D(scene, key, source) {
  const p3d = key === 'commuter' ? 'jacket' : 'scarf';
  const actor = await loadCivilian(scene, p3d, source ?? './models/s21/' + p3d + '.glb');
  if (actor.rig.bones.length !== 80) {
    actor.assets.dispose();
    actor.mesh.dispose();
    throw Error('Unexpected P3D skeleton');
  }
  actor.mesh.name = 'Buceo ' + key;
  actor.assets.rootNodes[0].scaling.setAll(bodyScale);
  return {
    ...actor,
    p3d,
    stats: () => ({ ...actor.stats(), p3d }),
    animate: p3dMotion(actor.pose),
  };
}
