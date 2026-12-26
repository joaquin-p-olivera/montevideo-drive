import { Mesh, Vector3 } from '@babylonjs/core';
import { gaitDistance } from '../walk-cycle.mjs';
import { commuterCamera, movementOverlay } from './civilian.js';
import { shared, load } from '../../../art/characters/crowd/loader.mjs';
import { actor } from '../../../art/characters/v3/movement.mjs';

// The simulation owns the route. Feed V3 native metres and relative turn,
// without replaying the art viewer's prerecorded promenade.
export function p3dMotion(body, mesh, ratio, update, scene, overlay) {
  let previous, previousWalker, travel, yaw, blend, speed, anticipation;
  return (time, idle, changed, person, reaction) => {
    const dt = time - previous;
    const reset =
      changed ||
      previousWalker !== person ||
      previous === undefined ||
      dt < 0 ||
      dt > 0.5 ||
      person.travel < travel;
    const scale = ratio * person.scale;
    if (reset) {
      blend = idle ? 0 : 1;
      speed = blend * 1.28;
      anticipation = 0;
    } else if (dt > 0) {
      speed = (person.travel - travel) / (dt * scale);
      blend += Math.max(-dt * 6, Math.min(dt * 6, Math.min(1, speed / 0.65) - blend));
      const turn = mesh.rotation.y - yaw;
      const rate = Math.atan2(Math.sin(turn), Math.cos(turn)) / dt;
      anticipation += (Math.max(-1, Math.min(1, rate * 0.25)) - anticipation) * Math.min(1, dt * 8);
    }
    const state = {
      seconds: time,
      travel: gaitDistance(person) / scale,
      phase: person.phase,
      speed,
      blend,
      anticipation,
      x: 0,
      z: 0,
      yaw: 0,
    };
    body.pose(state);
    overlay?.(person, reaction, scale);
    body.place(state, 0, 0);
    const camera = scene.activeCamera;
    if (camera) update(Vector3.Distance(camera.globalPosition, mesh.position));
    previousWalker = person;
    previous = time;
    travel = person.travel;
    yaw = mesh.rotation.y;
  };
}

export function crowdLoader(pages, params) {
  const index = (name) => (/^[0-3]$/.test(params.get(name)) ? Number(params.get(name)) : 0);
  const page = pages[index('outfit')],
    first = index('pair') * 2;
  // P3D's loader resolves files relative to ./assets/ in its standalone viewer.
  const file = (name) => '../models/s21/' + name;
  let materials;
  return async (scene, key) => {
    const id = first + Number(key === 'resident');
    const entry = page.actors[id];
    materials ??= shared(scene, { images: page.images.map(file) });
    const { model, update } = await load(scene, { file: file(entry.file) }, materials);
    const root = model.meshes[0];
    const mesh = new Mesh('Buceo ' + key, scene);
    mesh.setEnabled(false);
    root.parent = mesh;
    try {
      const rig = model.skeletons[0];
      if (rig?.bones.length !== 80 || model.meshes.filter((m) => m.skeleton).length !== entry.parts)
        throw Error('Unexpected P3D rig');
      for (const m of model.meshes) m.receiveShadows = true;
      const body = actor(model, entry.key.startsWith('f'), true, id);
      const ratio = entry.height / entry.bind / root.scaling.y;
      // Scale both the body and its per-frame sole correction.
      const fit = new Mesh('P3D height', scene);
      fit.parent = mesh;
      root.parent = fit;
      fit.scaling.setAll(ratio);
      root.rotationQuaternion = null;
      const p3d = entry.key;
      const textures = [...materials.body.getActiveTextures(), ...materials.hair.getActiveTextures()];
      return {
        mesh,
        rig,
        assets: model,
        get p3d() {
          return textures.every((t) => t.isReady() && !t.loadingError) ? p3d : null;
        },
        animate: p3dMotion(body, mesh, ratio, update, scene, movementOverlay(model)),
        stats: () => ({
          visible: mesh.isEnabled(),
          bones: rig.bones.length,
          triangles: model.meshes.reduce((s, m) => s + m.getTotalIndices() / 3, 0),
          p3d,
          style: entry.style,
        }),
        camera: (mode) => (mesh.isEnabled() ? commuterCamera(mesh, mode) : null),
      };
    } catch (error) {
      mesh.dispose();
      for (const g of model.animationGroups) g.dispose();
      for (const s of model.skeletons) s.dispose();
      throw error;
    }
  };
}
