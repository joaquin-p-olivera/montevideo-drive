// Per-instance culling for big InstancedMeshes (trees, parked cars, palms, building details).
// three.js culls an InstancedMesh as a whole, so every instance of a city-wide mesh is drawn (twice with
// shadows). Every few frames this keeps only the instances inside the view frustum (with a margin, so shadows
// from just outside still fall in view) and within a distance that grows with the camera height, and packs
// them at the front of the instance buffer.
import * as THREE from 'three';

export class InstanceCuller {
  constructor() {
    this.items = [];
    this.lastView = null;
    this.frustum = new THREE.Frustum();
    this.pv = new THREE.Matrix4();
    this.sphere = new THREE.Sphere();
    this.t = 0;
  }

  add(mesh, { margin = 15, maxDist = 380, fixedDistance = false } = {}) {
    if (!mesh || !mesh.isInstancedMesh || (mesh.count < 32 && !mesh.userData.instanceLOD && !fixedDistance)) return;
    // Custom attributes (facade finishes, sign atlas rows) follow the same
    // permutation as transforms. Preserve original order across camera moves.
    const attributes = Object.values(mesh.geometry.attributes).filter(a => a.isInstancedBufferAttribute);
    if (attributes.some(a => a.meshPerAttribute !== 1)) return;
    const streams = attributes.map(attr => ({attr, source: attr.array.slice()}));
    const n = mesh.count;
    const src = mesh.instanceMatrix.array.slice(0, n * 16);
    const col = mesh.instanceColor ? mesh.instanceColor.array.slice(0, n * 3) : null;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    const r = mesh.geometry.boundingSphere.radius;
    const radius = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const e = src.subarray(i * 16, i * 16 + 16);
      const s = Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10]));
      radius[i] = r * s;
    }
    mesh.frustumCulled = false;
    this.lastView = null;
    const packed=new Int32Array(n).fill(-1);
    this.items.push({ mesh, n, src, col, streams, radius, margin, maxDist, fixedDistance, packed });
  }

  update(camera, dt, force = false) {
    this.t += dt;
    if (!force && this.t < 0.2) return;
    this.t = 0;
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // The source transforms here are static. Animated traffic and people
    // are culled separately, so a parked drone can reuse the packed buffers.
    if (!force && this.lastView?.equals(this.pv)) return;
    if (!this.lastView) this.lastView=new THREE.Matrix4();
    this.lastView.copy(this.pv);
    this.frustum.setFromProjectionMatrix(this.pv);
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    const reach = (d) => d + Math.max(0, cy) * 4.0;
    for (const it of this.items) {
      const { mesh, n, src, col, streams, radius } = it;
      const dst = mesh.instanceMatrix.array, dcol = mesh.instanceColor ? mesh.instanceColor.array : null;
      const lod = mesh.userData.instanceLOD;
      const lim = it.fixedDistance ? it.maxDist : reach(it.maxDist), lim2 = lim * lim;
      let k = 0, changed = false;
      for (let i = 0; i < n; i++) {
        const o = i * 16;
        const x = src[o + 12], y = src[o + 13], z = src[o + 14];
        const dx = x - cx, dz = z - cz;
        if (dx * dx + dz * dz > lim2) continue;
        if (lod && lod.near !== (dx*dx + dz*dz + (cy-y)**2 < lod.distance**2)) continue;
        this.sphere.center.set(x, y, z);
        this.sphere.radius = radius[i] + it.margin;
        if (!this.frustum.intersectsSphere(this.sphere)) continue;
        // Static instances retain their original IDs across camera changes.
        // A shift of the frustum often leaves the same visible set. Reuse
        // matching slots, including those restored after shrinking count.
        if(it.packed[k]===i) { k++; continue; }
        changed=true;
        it.packed[k]=i;
        dst.set(src.subarray(o, o + 16), k * 16);
        if (col) dcol.set(col.subarray(i * 3, i * 3 + 3), k * 3);
        for (const {attr, source} of streams) {
          const size = attr.itemSize;
          for (let j = 0; j < size; j++) attr.array[k*size+j] = source[i*size+j];
        }
        k++;
      }
      mesh.count = k;
      if (!k || !changed) continue;
      uploadVisible(mesh.instanceMatrix,k);
      if (dcol) uploadVisible(mesh.instanceColor,k);
      for (const {attr} of streams) uploadVisible(attr,k);
    }
  }
}

function uploadVisible(attribute,count) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0,count*attribute.itemSize);
  attribute.needsUpdate=true;
}
