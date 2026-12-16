import * as THREE from 'three';

// shopReflections uses layer 2. Its single sun and HDR target need
// different programs from the two suns in the Ultra colour pass.
export async function warmShopReflections(renderer, scene, camera) {
  if (!renderer.compileAsync) return 0;
  const view = camera.clone(false);
  view.layers.set(2);
  const batch = new THREE.Group();
  // compileAsync filters lights by layer but visits *all* mesh materials.
  // Supply just the reflected geometry, without reparenting live objects
  // or copying their instance buffers. No draw or mirror selection occurs.
  scene.traverseVisible(o => {
    if (!o.isMesh || !view.layers.test(o.layers) || o.material.visible === false) return;
    const mesh = o.isInstancedMesh
      ? new THREE.InstancedMesh(o.geometry, o.material, 0)
      : new THREE.Mesh(o.geometry, o.material);
    if (o.isInstancedMesh) {
      mesh.instanceColor = o.instanceColor;
      mesh.morphTexture = o.morphTexture;
    }
    batch.add(mesh);
  });
  if (!batch.children.length) return 0;

  const target = new THREE.WebGLRenderTarget(1, 1, {type: THREE.HalfFloatType});
  const previous = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
  try {
    let ready;
    try {
      renderer.setRenderTarget(target);
      // Without parallel linking Three.js falls back to a timer. Start the
      // same programs synchronously instead of delaying Play for that timer.
      if (renderer.extensions.has('KHR_parallel_shader_compile')) {
        ready = renderer.compileAsync(batch, view, scene);
      } else {
        renderer.compile(batch, view, scene);
      }
    } finally {
      // Restore synchronously, before yielding to resize or input handlers.
      renderer.setRenderTarget(previous, face, mip);
      target.dispose();
    }
    await ready;
    return batch.children.length;
  } catch (error) {
    console.warn('Shop shaders will compile on first use', error);
    return 0;
  }
}
