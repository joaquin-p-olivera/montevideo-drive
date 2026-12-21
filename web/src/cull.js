// Per-instance culling for big InstancedMeshes (trees, parked cars, palms, building details).
// three.js culls an InstancedMesh as a whole, so every instance of a city-wide mesh is drawn (twice with
// shadows). Every few frames this keeps only the instances inside the view frustum (with a margin, so shadows
// from just outside still fall in view) and within a distance that grows with the camera height, and packs
// them at the front of the instance buffer.
import * as THREE from 'three';

// A vehicle batch changes with traffic or the static LOD packing, so a
// cached bounding sphere can go stale. Test its live slots separately for
// each Three camera without touching the shared colour or shadow streams.
const instancePose = new THREE.Matrix4();
const partBounds = new THREE.Sphere();
function intersectsVehicles(frustum) {
  const bounds = this.geometry.boundingSphere;
  for (let i = 0; i < this.count; i++) {
    this.getMatrixAt(i, instancePose);
    partBounds.copy(bounds).applyMatrix4(instancePose).applyMatrix4(this.matrixWorld);
    // Leave a centimetre for floating-point error at the clipping planes.
    partBounds.radius += 0.01;
    if (frustum.intersectsSphere(partBounds)) return true;
  }
  return false;
}

export function cullVehicleBatch(mesh) {
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  mesh.frustumCulled = true;
  mesh.intersectsFrustum = intersectsVehicles;
}

// Near-only details (hedges, shutter slats, parked cars) have a hard
// distance limit independent of altitude. Bin their source IDs by *camera*
// cell. A cell is two radii wide, so each ID belongs to at most four cells.
// The square conservatively encloses every possible XZ projection of the
// distance test. No sorting, sets or neighbourhood scans during an update.
function cameraCells(src, n, distance) {
  if (n < 128 || !(distance > 0 && distance <= 100)) return null;
  const span = 2 * distance,
    cells = new Map();
  for (let i = 0; i < n; i++) {
    const x = src[16 * i + 12],
      z = src[16 * i + 14];
    // Keep both coordinates within the signed 16-bit cell key.
    if (!(Math.max(Math.abs(x), Math.abs(z)) / span < 32767)) return null;
    const right = Math.floor((x + distance) / span),
      bottom = Math.floor((z + distance) / span);
    for (let j = Math.floor((z - distance) / span); j <= bottom; j++) {
      for (let k = Math.floor((x - distance) / span); k <= right; k++) {
        const key = k + 65536 * j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(i);
      }
    }
  }
  return { cells, span, distance };
}

export class InstanceCuller {
  constructor(stableLevels = false) {
    this.levelEye = stableLevels ? new THREE.Vector3() : null;
    this.items = [];
    this.lastView = null;
    this.frustum = new THREE.Frustum();
    this.pv = new THREE.Matrix4();
    this.sphere = new THREE.Sphere();
    this.t = 0;
  }

  add(mesh, { margin = 15, maxDist = 380, fixedDistance = false } = {}) {
    if (!mesh || !mesh.isInstancedMesh || (mesh.count < 32 && !mesh.userData.instanceLOD && !fixedDistance))
      return;
    // Custom attributes (facade finishes, sign atlas rows) follow the same
    // permutation as transforms. Preserve original order across camera moves.
    const attributes = Object.values(mesh.geometry.attributes).filter((a) => a.isInstancedBufferAttribute);
    if (attributes.some((a) => a.meshPerAttribute !== 1)) return;
    const streams = attributes.map((attr) => ({ attr, source: attr.array.slice() }));
    const n = mesh.count;
    const src = mesh.instanceMatrix.array.slice(0, n * 16);
    const col = mesh.instanceColor ? mesh.instanceColor.array.slice(0, n * 3) : null;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    const r = mesh.geometry.boundingSphere.radius;
    const radius = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * 16;
      const s = Math.max(
        Math.hypot(src[o], src[o + 1], src[o + 2]),
        Math.hypot(src[o + 4], src[o + 5], src[o + 6]),
        Math.hypot(src[o + 8], src[o + 9], src[o + 10])
      );
      radius[i] = r * s;
    }
    // The packing margin keeps cars just behind the camera for shadows
    // and mirrors. Skip their draw if this particular pass sees none.
    if (mesh.userData.instanceLOD && mesh.name.startsWith('vehicle-')) cullVehicleBatch(mesh);
    else mesh.frustumCulled = false;
    this.lastView = null;
    const packed = new Int32Array(n).fill(-1);
    const lod = mesh.userData.instanceLOD;
    const grid = cameraCells(src, n, lod?.near ? lod.distance : fixedDistance ? maxDist : Infinity);
    this.items.push({ mesh, n, src, col, streams, radius, margin, maxDist, fixedDistance, packed, grid });
  }

  update(camera, dt, force = false) {
    this.t += dt;
    if (!force && this.t < 0.2) return;
    this.t = 0;
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // The source transforms here are static. Animated traffic and people
    // are culled separately, so a parked drone can reuse the packed buffers.
    if (!force && this.lastView?.equals(this.pv)) return;
    // A shared one-metre dead band keeps both halves of every LOD pair
    // in sync, even when a material batch is outside its candidate grid.
    // Frustum, shadows and distance culling still use the true camera.
    if (this.levelEye) {
      const d = this.levelEye.distanceTo(camera.position);
      if (!this.lastView || d > 15) this.levelEye.copy(camera.position);
      else if (d > 1) this.levelEye.lerp(camera.position, 1 - 1 / d);
    }
    if (!this.lastView) this.lastView = new THREE.Matrix4();
    this.lastView.copy(this.pv);
    this.frustum.setFromProjectionMatrix(this.pv);
    const cx = camera.position.x,
      cy = camera.position.y,
      cz = camera.position.z;
    const reach = (d) => d + Math.max(0, cy) * 4.0;
    for (const it of this.items) {
      const { mesh, n, src, col, streams, radius } = it;
      const dst = mesh.instanceMatrix.array,
        dcol = mesh.instanceColor ? mesh.instanceColor.array : null;
      const lod = mesh.userData.instanceLOD;
      const lim = it.fixedDistance ? it.maxDist : reach(it.maxDist),
        lim2 = lim * lim;
      const lod2 = lod ? lod.distance ** 2 : 0;
      const eye = (lod && this.levelEye) || camera.position;
      const grid = it.grid;
      let ids,
        count = n;
      // If an LOD is reconfigured at runtime, fall back to the full scan
      // unless one of the current distance limits still fits the index.
      if (grid && (lim2 <= grid.distance ** 2 || (lod?.near && lod2 <= grid.distance ** 2))) {
        const origin = lod?.near && lod2 <= grid.distance ** 2 ? eye : camera.position;
        ids = grid.cells.get(Math.floor(origin.x / grid.span) + 65536 * Math.floor(origin.z / grid.span));
        count = ids?.length ?? 0;
      }
      let k = 0,
        first = n,
        end = 0;
      for (let j = 0; j < count; j++) {
        const i = ids ? ids[j] : j;
        const o = i * 16;
        const x = src[o + 12],
          y = src[o + 13],
          z = src[o + 14];
        const dx = x - cx,
          dz = z - cz;
        const flat = dx * dx + dz * dz;
        if (flat > lim2) continue;
        if (lod && lod.near !== (x - eye.x) ** 2 + (z - eye.z) ** 2 + (eye.y - y) ** 2 < lod2) continue;
        // The Rivera lab can split the near range into two disjoint
        // tiers. Use the same stabilised eye and tie-break as above.
        if (
          typeof __SCENE_LAB__ !== 'undefined' &&
          __SCENE_LAB__ &&
          lod?.minDistance &&
          (x - eye.x) ** 2 + (z - eye.z) ** 2 + (eye.y - y) ** 2 < lod.minDistance ** 2
        )
          continue;
        this.sphere.center.set(x, y, z);
        this.sphere.radius = radius[i] + it.margin;
        if (!this.frustum.intersectsSphere(this.sphere)) continue;
        // Static instances retain their original IDs across camera changes.
        // A shift of the frustum often leaves the same visible set. Reuse
        // matching slots, including those restored after shrinking count.
        if (it.packed[k] === i) {
          k++;
          continue;
        }
        first = Math.min(first, k);
        end = k + 1;
        it.packed[k] = i;
        // Avoid allocating one or two typed-array views per moved ID.
        for (let a = 0; a < 16; a++) dst[k * 16 + a] = src[o + a];
        if (col) for (let a = 0; a < 3; a++) dcol[k * 3 + a] = col[i * 3 + a];
        for (const { attr, source } of streams) {
          const size = attr.itemSize;
          for (let j = 0; j < size; j++) attr.array[k * size + j] = source[i * size + j];
        }
        k++;
      }
      mesh.count = k;
      if (!end) continue;
      uploadChanged(mesh.instanceMatrix, first, end);
      if (dcol) uploadChanged(mesh.instanceColor, first, end);
      for (const { attr } of streams) uploadChanged(attr, first, end);
    }
  }
}

// WebGL consumes and clears updateRanges on upload. Keep pending edits if
// several culls run before the next draw, even across an empty visible set.
function uploadChanged(attribute, first, end) {
  let lo = first * attribute.itemSize,
    hi = end * attribute.itemSize;
  for (const range of attribute.updateRanges) {
    lo = Math.min(lo, range.start);
    hi = Math.max(hi, range.start + range.count);
  }
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(lo, hi - lo);
  attribute.needsUpdate = true;
}
