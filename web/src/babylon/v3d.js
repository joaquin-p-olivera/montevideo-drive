// This entry lives in the optional civilian bundle. The standard player
// remains available until the complete, right-handed model is validated.
import '@babylonjs/loaders/glTF/2.0/glTFLoader.js';
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_materials_clearcoat.js';
import { LoadAssetContainerAsync } from '@babylonjs/core';
import { bindSedan } from '../vehicle-rig.mjs';
import { assetBytes } from './asset-streams.js';

export async function loadV3D(pilot, variant, shadow, scene) {
  const player = scene.getTransformNodeByName('Player');
  const shell = player?.getChildren((node) => node.name === 'Suspension')[0];
  if (!scene.useRightHandedSystem || !shell || pilot.start.shape !== 'sedan' || pilot.hero?.variant)
    throw Error('V3D requires the original sedan chassis');
  if (variant !== 'civil' && variant !== 'taxi') throw Error('Unknown V3D variant');
  const bytes = await assetBytes('./models/s21/' + variant + '-0.glb');
  const pack = await LoadAssetContainerAsync(new Uint8Array(bytes), scene, { pluginExtension: '.glb' });
  const casters = [];
  try {
    const [root, ...parts] = pack.meshes;
    const byName = new Map(parts.map((m) => [m.name, m]));
    const wheels = parts.filter((m) => /^(Front|Rear)(Left|Right)$/.test(m.name));
    const rig = bindSedan(variant, wheels);
    const required = ['Paint', 'Trim', 'Glass', 'Cabin', 'Tail', 'Lights'];
    if (variant === 'taxi') required.push('Dispatch');
    if (
      required.some((name) => !byName.has(name)) ||
      parts.some((m) => m.parent !== root || !m.material || !m.getTotalIndices())
    )
      throw Error('Incomplete V3D sedan');

    const old = player.getChildMeshes().filter((m) => m.name !== 'contact');
    const glass = byName.get('Glass');
    glass.material.needDepthPrePass = true;
    glass.material.directIntensity = 0.44;
    // Local reflection probes and street lighting recognize these finishes.
    for (const key of ['Paint', 'Glass']) {
      const mesh = byName.get(key);
      mesh.material.name = mesh.name = 'car-' + key.toLowerCase();
    }
    const front = byName.get('Lights').material.emissiveColor;
    const rear = byName.get('Tail').material.emissiveColor;
    let dark = false,
      stopping = false;
    function tail() {
      rear.set(stopping ? 1.35 : dark ? 0.91 : 0.17, stopping ? 0.018 : 0.006, 0.003);
    }
    function night(on) {
      dark = on;
      if (on) front.set(1.34, 1.55, 1.8);
      else front.set(0.11, 0.095, 0.071);
      tail();
    }
    function brake(on) {
      if (stopping === !!on) return;
      stopping = !!on;
      tail();
    }
    function suspend(state) {
      shell.rotation.set(state.bodyRoll ?? 0, 0, state.bodyPitch ?? 0);
      rig.update(state.distance, state.steer);
      brake(state.braking);
    }
    night(false);
    const triangles = parts.reduce((n, m) => n + m.getTotalIndices() / 3, 0);
    pack.addAllToScene();
    root.parent = shell;
    // Each V3D wheel already has its own handed geometry and local pivot.
    // The old Axle transforms would mirror the left wheels a second time.
    for (const wheel of wheels) wheel.parent = player;
    for (const part of parts) {
      part.receiveShadows = true;
      if (part !== glass) {
        casters.push(part);
        shadow.addShadowCaster(part, false);
      }
    }
    for (const mesh of old) shadow.removeShadowCaster(mesh, false);
    // Dispose wheel instances before their source. Keep shared materials
    // and the existing contact patch used by the district renderer.
    for (const mesh of old.reverse()) if (!mesh.isDisposed()) mesh.dispose();
    pilot.hero = { variant, triangles, night, brake, suspend };
    return pilot.hero;
  } catch (error) {
    for (const mesh of casters) shadow.removeShadowCaster(mesh, false);
    pack.dispose();
    throw error;
  }
}
