import * as THREE from 'three';

// shopReflections uses layer 2. Its single sun and HDR target need
// different programs from the two suns in the Ultra colour pass.
export async function warmShopReflections(renderer, scene, camera) {
  if (!renderer.compileAsync) return 0;
  const view = camera.clone(false);
  view.layers.set(2);
  const batch = new THREE.Group(),
    sources = [];
  // compileAsync filters lights by layer but visits *all* mesh materials.
  // Supply just the reflected geometry, without reparenting live objects
  // or copying their instance buffers.
  scene.traverseVisible((o) => {
    if (!o.isMesh || !view.layers.test(o.layers) || o.material.visible === false) return;
    const mesh = o.isInstancedMesh
      ? new THREE.InstancedMesh(o.geometry, o.material, 0)
      : new THREE.Mesh(o.geometry, o.material);
    if (o.isInstancedMesh) {
      mesh.instanceColor = o.instanceColor;
      mesh.morphTexture = o.morphTexture;
    }
    batch.add(mesh);
    sources.push(o);
  });
  if (!batch.children.length) return 0;

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const previous = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace(),
    mip = renderer.getActiveMipmapLevel();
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
    // Linking does not exercise the first draw (uniform lookup, textures,
    // vertex bindings and driver pipeline). Do that before driving as well.
    if (renderer.render) primeShopDraw(renderer, scene, view, sources);
    return batch.children.length;
  } catch (error) {
    console.warn('Shop reflection warmup incomplete', error);
    return 0;
  }
}

// Submit a triangle per reflected mesh to a tiny HDR target, with the same
// layer, lighting, instance buffers and materials as the actual mirror.
// Never select a pane or advance its history. No readback or GPU wait.
function primeShopDraw(renderer, scene, view, sources) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const previous = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace(),
    mip = renderer.getActiveMipmapLevel();
  const { autoUpdate, needsUpdate } = renderer.shadowMap;
  const { sortObjects } = renderer;
  const ranges = new Map();
  const saved = sources.map((o) => [o, o.frustumCulled, o.count]);
  try {
    // Sorting would cache a bounding sphere for just the first instance.
    renderer.sortObjects = false;
    renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
    for (const o of sources) {
      const range = o.geometry.drawRange;
      if (!ranges.has(range)) ranges.set(range, range.count);
      range.count = Math.min(range.count, 3);
      if (o.isInstancedMesh) o.count = Math.min(o.count, 1);
      o.frustumCulled = false;
    }
    renderer.setRenderTarget(target);
    renderer.render(scene, view);
  } finally {
    for (const [o, culled, count] of saved) {
      o.frustumCulled = culled;
      if (o.isInstancedMesh) o.count = count;
    }
    for (const [range, count] of ranges) range.count = count;
    renderer.sortObjects = sortObjects;
    Object.assign(renderer.shadowMap, { autoUpdate, needsUpdate });
    renderer.setRenderTarget(previous, face, mip);
    target.dispose();
  }
}
