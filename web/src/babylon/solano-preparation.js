import { groundCoords } from './bounce.js';
import { upload } from './streaming.js';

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
  for (const kind of ['sea', 'sand', 'promenade', 'beach-path', 'garage']) {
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

export function prepareInstances(scene, draw) {
  // Empty batches retain one zero matrix. Use their real vertex layouts
  // after actor culling and restore the culling decision before returning.
  const hidden = [];
  const observer = scene.onBeforeRenderObservable.add(() => {
    const walker = scene.getTransformNodeByName('rambla-runner');
    if (walker && !walker.isEnabled(false)) {
      hidden.push(walker);
      walker.setEnabled(true);
    }
    for (const mesh of scene.meshes) {
      if (
        (mesh.name === 'verge-grass' || mesh.name === 'npc-lamp') &&
        mesh.hasThinInstances &&
        !mesh.isEnabled(false)
      ) {
        hidden.push(mesh);
        mesh.setEnabled(true);
      }
    }
  });
  try {
    draw();
  } finally {
    scene.onBeforeRenderObservable.remove(observer);
    for (const mesh of hidden) mesh.setEnabled(false);
  }
}
