import { Effect } from '@babylonjs/core';
import { WebGPUCacheBindGroups } from '@babylonjs/core/Engines/WebGPU/webgpuCacheBindGroups.js';
import { groundCoords } from './bounce.js';
import { upload } from './streaming.js';

// Play owns one engine per page. A sector can disappear
// entirely, taking the last reference to a shared effect with it. Keep
// compiled variants for the device lifetime, not the evicted tile buffers.
export function retainStudyEffects(engine) {
  const previous = Effect.PersistentMode;
  Effect.PersistentMode = true;
  engine.onDisposeObservable.addOnce(() => {
    Effect.PersistentMode = previous;
  });
}

// Babylon keys the global bind-group lookup by buffer IDs. Evicted tiles
// never reuse their old IDs. Bound lookup history on the single-engine
// game page, leaving active draw contexts and compiled pipelines intact.
// The threshold is in creations, not bytes. Check only between frames.
export function studyBindings(cache = WebGPUCacheBindGroups) {
  let resets = 0;
  return {
    afterFrame() {
      if (cache.NumBindGroupsCreatedTotal < 8192) return;
      cache.ResetCache();
      resets++;
    },
    stats: () => ({
      bindGroupResets: resets,
      bindGroupCreationsSinceReset: cache.NumBindGroupsCreatedTotal,
    }),
  };
}

// Babylon selects a different vertex shader for identity texture matrices.
// Keep the animated path from time zero, even before the first driving step.
export function animatedUVs(materials, solano) {
  materials.get('sky').albedoTexture.optimizeUVAllocation = false;
  const waves = materials.get('sea')?.bumpTexture;
  if (!solano && waves) waves.optimizeUVAllocation = false;
}

// A degenerate triangle goes through the real render pass (including MSAA
// or prepass state), but covers no pixels and needs no extra sector fetch.
export function surfaceSamples(scene, materials, ground) {
  const samples = [];
  for (const kind of [
    'sea',
    'sand',
    'promenade',
    'beach-path',
    'garage',
    'gate-bars',
    'columns',
    'panel-concrete',
    'balcony-rail',
    'shop-glass',
    'retail-room',
    'retail-logo',
    'lime',
    'verdi-glass',
  ]) {
    if (!materials.has(kind)) continue;
    const g = {
      kind,
      positions: new Float32Array(9),
      normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
      colors: new Float32Array(12).fill(1),
      uv: new Float32Array(6),
      indices: new Uint16Array([0, 1, 2]),
    };
    groundCoords(g, ground);
    const mesh = upload(scene, { g, materials });
    mesh.alwaysSelectAsActiveMesh = true;
    samples.push(mesh);
  }
  return samples;
}

const intermittent = new Set([
  'Street lamp glow',
  'Left indicator',
  'Right indicator',
  'Mate',
  'Termo',
  'Bombilla',
]);

export function prepareInstances(scene, draw, warmPlay = false, variants = []) {
  // Empty batches retain one zero matrix. Use their real vertex layouts
  // after actor culling and restore the culling decision before returning.
  const hidden = [];
  const forced = [];
  function enable(node) {
    if (node && !node.isEnabled(false)) {
      hidden.push(node);
      node.setEnabled(true);
    }
  }
  function force(mesh) {
    enable(mesh);
    if (!mesh.alwaysSelectAsActiveMesh) {
      forced.push(mesh);
      mesh.alwaysSelectAsActiveMesh = true;
    }
  }
  const observer = scene.onBeforeRenderObservable.add(() => {
    // An inactive tier remains resident even when there are no nearby
    // instances. Its real layout must reach the prepass and colour pass.
    for (const mesh of variants) force(mesh);
    // The avatar's contact shadow and the different bus LODs may all
    // start outside the frustum. Warm their actual layouts behind loading.
    for (const name of ['rambla-runner', 'CUTCSA diesel', 'CUTCSA electric']) {
      const root = scene.getTransformNodeByName(name);
      if (!root) continue;
      enable(root);
      for (const part of root.getDescendants()) {
        if (part.geometry) force(part);
        else enable(part);
      }
    }
    // Prime a representative of each already loaded pedestrian rig. They
    // share outfits, but the skeleton and skinning attributes can differ.
    const rigs = new Set();
    for (const mesh of scene.meshes) {
      if (warmPlay && mesh.skeleton && mesh.name.startsWith('Civilian_')) {
        const key = [
          mesh.skeleton.bones.length,
          mesh.material?.uniqueId,
          mesh.numBoneInfluencers,
          mesh.morphTargetManager?.numInfluencers,
        ].join('/');
        if (rigs.has(key)) continue;
        rigs.add(key);
        for (let node = mesh.parent; node; node = node.parent) enable(node);
        force(mesh);
      }
      if (warmPlay && mesh.name === 'npc-glass' && mesh.hasThinInstances) force(mesh);
      if (warmPlay && mesh.name === 'Luminaires') enable(mesh);
      // The first turn, pedestrian props and the two lamp passes otherwise
      // compile synchronously while driving. Restore even a disabled parent.
      if (warmPlay && intermittent.has(mesh.name)) {
        for (let node = mesh.parent; node; node = node.parent) enable(node);
        force(mesh);
      }
      if ((mesh.name === 'verge-grass' || mesh.name === 'npc-lamp') && mesh.hasThinInstances) enable(mesh);
    }
  });
  try {
    draw();
  } finally {
    scene.onBeforeRenderObservable.remove(observer);
    for (const mesh of forced) mesh.alwaysSelectAsActiveMesh = false;
    for (const mesh of hidden) mesh.setEnabled(false);
  }
}
