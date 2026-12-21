import { estimateTexture } from '../viability/memory.mjs';

// One inventory per decoded GLB, including hidden dependency nodes. The
// adapter finishes material setup before retain(), even if parsing raced
// with cancellation. Hold shared resources until the last layer leaves.
function inventory(root) {
  const items = new Map();
  function buffer(attr) {
    const storage = attr?.isInterleavedBufferAttribute ? attr.data : attr;
    if (storage?.array) items.set(storage, 'buffer');
  }
  function texture(t) {
    if (!t?.isTexture || items.has(t)) return;
    items.set(t, 'texture');
    // Texture.dispose() frees GPU storage but leaves ImageBitmaps open.
    // Several texture objects can share the same decoded bitmap.
    for (const image of Array.isArray(t.image) ? t.image : [t.image]) {
      if (typeof image?.close === 'function') items.set(image, 'bitmap');
    }
  }
  function material(m) {
    if (!m || items.has(m)) return;
    items.set(m, 'material');
    for (const value of Object.values(m)) texture(value);
    for (const uniform of Object.values(m.uniforms ?? {})) {
      const value = uniform?.value;
      if (Array.isArray(value)) value.forEach(texture);
      else texture(value);
    }
  }
  root.traverse((obj) => {
    const g = obj.geometry;
    if (g && !items.has(g)) {
      items.set(g, 'geometry');
      buffer(g.index);
      Object.values(g.attributes).forEach(buffer);
      for (const attrs of Object.values(g.morphAttributes)) attrs.forEach(buffer);
    }
    if (obj.isInstancedMesh) {
      items.set(obj, 'instances');
      buffer(obj.instanceMatrix);
      buffer(obj.instanceColor);
    }
    if (Array.isArray(obj.material)) obj.material.forEach(material);
    else material(obj.material);
    material(obj.customDepthMaterial);
    material(obj.customDistanceMaterial);
  });
  return items;
}

// Logical buffer bytes and mip estimates for the streamed layers only.
// StreamManager separately budgets GLB transfer sizes. Neither value is
// total VRAM. Update counters on ownership changes, never on camera ticks.
export function createLayerMemory() {
  const layers = new Map(),
    refs = new Map();
  const live = {
    layers: 0,
    geometries: 0,
    materials: 0,
    textures: 0,
    geometryBytes: 0,
    textureBytes: 0,
    unknownTextures: 0,
    bytes: 0,
  };
  const peak = { ...live };

  function retain(root) {
    if (layers.has(root)) return root;
    const items = inventory(root);
    layers.set(root, items);
    live.layers++;
    for (const [item, kind] of items) {
      const entry = refs.get(item);
      if (entry) {
        entry.uses++;
        continue;
      }
      const first = { uses: 1, bytes: 0 };
      refs.set(item, first);
      if (kind === 'geometry') live.geometries++;
      if (kind === 'material') live.materials++;
      if (kind === 'buffer') {
        first.bytes = item.array.byteLength;
        live.geometryBytes += first.bytes;
      }
      if (kind === 'texture') {
        live.textures++;
        first.bytes = estimateTexture(item);
        if (first.bytes === null) live.unknownTextures++;
        else live.textureBytes += first.bytes;
      }
    }
    live.bytes = live.geometryBytes + live.textureBytes;
    for (const key of Object.keys(live)) peak[key] = Math.max(peak[key], live[key]);
    return root;
  }

  function release(root) {
    const items = layers.get(root);
    if (!items) return;
    layers.delete(root);
    live.layers--;
    root.removeFromParent();
    for (const [item, kind] of items) {
      const entry = refs.get(item);
      if (--entry.uses) continue;
      refs.delete(item);
      if (kind === 'geometry') live.geometries--;
      if (kind === 'material') live.materials--;
      if (kind === 'texture') {
        live.textures--;
        if (entry.bytes === null) live.unknownTextures--;
        else live.textureBytes -= entry.bytes;
      }
      if (kind === 'buffer')
        live.geometryBytes -= entry.bytes; // freed by geometry/instance
      else if (kind === 'bitmap') item.close();
      else item.dispose();
    }
    live.bytes = live.geometryBytes + live.textureBytes;
  }

  return { retain, release, snapshot: () => ({ ...live, peak: { ...peak } }) };
}
