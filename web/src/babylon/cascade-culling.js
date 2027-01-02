import { outsideSweep } from './instance-view.js';

// Only opt in streams with world-space instance transforms. The bounds are
// local to one prototype, before Babylon expands them over the whole batch.
const batches = new WeakMap();
const singleBatches = new WeakMap();
export function shadowBatch(mesh, matrices, bounds, singleBounds = null) {
  if (bounds) batches.set(mesh, { matrices, bounds });
  if (singleBounds) singleBatches.set(mesh, { matrices, bounds: singleBounds });
}

// Cut only a trailing run: no repacking, changes of order or buffer writes.
// A different cascade can require a different prefix of the same stream.
function casterCount(batch, count, m, limit, planes, light, mirrors) {
  const {
    matrices: t,
    bounds: { a, b, c, cx = 0, cy = 0, cz = 0 },
  } = batch;
  for (; count > 0; count--) {
    const j = 16 * (count - 1);
    const x = t[j + 12] + t[j] * cx + t[j + 4] * cy + t[j + 8] * cz;
    const y = t[j + 13] + t[j + 1] * cx + t[j + 5] * cy + t[j + 9] * cz;
    const z = t[j + 14] + t[j + 2] * cx + t[j + 6] * cy + t[j + 10] * cz;
    // Allow for wind displacement as well as projection and filter margins.
    const w = 2 + Math.abs(t[j]) * a + Math.abs(t[j + 4]) * b + Math.abs(t[j + 8]) * c;
    const h = 2 + Math.abs(t[j + 1]) * a + Math.abs(t[j + 5]) * b + Math.abs(t[j + 9]) * c;
    const d = 2 + Math.abs(t[j + 2]) * a + Math.abs(t[j + 6]) * b + Math.abs(t[j + 10]) * c;
    if (
      !offMap(x, y, z, w, h, d, m, limit) &&
      (!planes || !outsideSweep(planes, light, x, y, z, w, h, d, mirrors))
    )
      break;
  }
  return count;
}

// Project the world AABB onto the two axes of the orthographic shadow map.
// Ignore depth so even a distant wall between the sun and the camera can cast.
function offMap(cx, cy, cz, w, h, d, m, limit) {
  for (let axis = 0; axis < 2; axis++) {
    const x = m[axis],
      y = m[axis + 4],
      z = m[axis + 8];
    const center = x * cx + y * cy + z * cz + m[axis + 12];
    const radius = Math.abs(x) * w + Math.abs(y) * h + Math.abs(z) * d;
    if (Math.abs(center) > limit + radius) return true;
  }
  return false;
}

export function cascadeCulling(shadow, single = false) {
  const map = shadow.getShadowMap();
  const cascaded = shadow.numCascades > 1;
  if (!cascaded && !(single && shadow.getTransformMatrix && map.getRenderWidth)) return null;
  if (map.getCustomRenderList) return null;
  const tiles = new WeakSet();
  let receivers, mirrors;
  // Use the same view depths as the CSM fragment shader. Slice the
  // receivers only: a roof outside this split can still cast into it.
  const slice = [];
  const clip = { normal: null, d: 0 };
  function splitReceivers(layer) {
    const split = shadow._viewSpaceFrustumsZ?.[0];
    const end = shadow._viewSpaceFrustumsZ?.[1];
    const overlap = shadow.cascadeBlendPercentage;
    if (
      !receivers ||
      receivers.length !== 6 ||
      shadow.numCascades !== 2 ||
      !(split > 0 && split < end && overlap >= 0 && overlap <= 1)
    )
      return receivers;
    for (let i = 0; i < 6; i++) slice[i] = receivers[i];
    // Near plane includes camera.minZ and the sweep adds four metres
    // of filter slack. Starting the far slice early retains the blend.
    const near = receivers[0];
    clip.normal = layer === 0 ? receivers[1].normal : near.normal;
    clip.d = layer === 0 ? split - near.d : near.d - split * (1 - overlap);
    slice[layer === 0 ? 1 : 0] = clip;
    return slice;
  }
  // The box comes from the static tile itself, including long roofs and
  // markings across cell boundaries. Never use the centre as a proxy.
  function misses(mesh, m, planes) {
    const box = mesh.getBoundingInfo().boundingBox;
    const c = box.centerWorld,
      r = box.extendSizeWorld;
    if (offMap(c.x, c.y, c.z, r.x, r.y, r.z, m, limit)) return true;
    if (!planes) return false;
    return outsideSweep(planes, shadow.getLight(), c.x, c.y, c.z, r.x, r.y, r.z, mirrors);
  }
  const passes = Array.from({ length: cascaded ? shadow.numCascades : 1 }, () => ({
    list: [],
    total: 0,
    rejected: 0,
    skippedIndices: 0,
  }));
  // Four texels of safety on each edge for filtering and rounding.
  const limit = 1 + 8 / map.getRenderWidth();
  const restore = new Map();
  function restoreCounts() {
    for (const [mesh, count] of restore) mesh.thinInstanceCount = count;
    restore.clear();
  }
  map.onAfterRenderObservable?.add(restoreCounts);
  map.getCustomRenderList = (layer, meshes, count) => {
    restoreCounts();
    const pass = passes[layer];
    if (!pass) return null;
    pass.total = count;
    pass.rejected = pass.skippedIndices = pass.list.length = 0;
    const m = (cascaded ? shadow.getCascadeTransformMatrix(layer) : shadow.getTransformMatrix())?.m;
    if (!m || m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1) return null;
    const planes = splitReceivers(layer);
    for (let i = 0; i < count; i++) {
      const mesh = meshes[i];
      if (tiles.has(mesh) && misses(mesh, m, planes)) {
        pass.rejected++;
        pass.skippedIndices += mesh.getTotalIndices();
        continue;
      }
      const batch = cascaded ? receivers && batches.get(mesh) : singleBatches.get(mesh);
      // Single-map Play leaves shared buffers and instance counts intact.
      // Stop at the first potential caster, including the full filter margin.
      if (!cascaded && batch && mesh.isEnabled() && !casterCount(batch, mesh.thinInstanceCount, m, limit)) {
        pass.rejected++;
        pass.skippedIndices += mesh.thinInstanceCount * mesh.getTotalIndices();
        continue;
      }
      if (cascaded && batch && mesh.isEnabled()) {
        const original = mesh.thinInstanceCount;
        const kept = casterCount(batch, original, m, limit, planes, shadow.getLight(), mirrors);
        if (kept < original) {
          pass.skippedIndices += (original - kept) * mesh.getTotalIndices();
          if (!kept) {
            pass.rejected++;
            continue;
          }
          restore.set(mesh, original);
          mesh.thinInstanceCount = kept;
        }
      }
      pass.list.push(mesh);
    }
    return pass.list;
  };
  map.onAfterUnbindObservable.add(() => {
    restoreCounts();
    for (const pass of passes) pass.list.length = 0;
  });
  return {
    restoreCounts,
    receivers(planes, reflected) {
      mirrors = reflected;
      receivers = cascaded ? planes : undefined;
    },
    track: (mesh) => tiles.add(mesh),
    stats: () => passes.map(({ total, rejected, skippedIndices }) => ({ total, rejected, skippedIndices })),
  };
}
