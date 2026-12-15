import * as THREE from 'three';

// One instanced wheel mesh per nearby moving vehicle type. Both the
// shadow and normal passes see the same transformations as the camera.
export class RollingWheels {
  constructor(model, material, count) {
    this.mesh = new THREE.InstancedMesh(model.running.wheel, material, 4 * count);
    this.mesh.name = 'rolling-wheels';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.axles = model.axles;
    this.radius = model.running.radius;
    this.local = new THREE.Matrix4();
    this.rotation = new THREE.Euler(0, 0, 0, 'YXZ');
  }

  place(slot, distance, steering, parent) {
    const [a, b] = this.axles;
    // Local forward is +X. At the contact patch rotational velocity
    // opposes translation. Flip the left wheel to keep its rim outside.
    const phase = distance / this.radius;
    let index = slot * 4;
    for (const x of [-a, a])
      for (const side of [-1, 1]) {
        const steer = x > 0 ? steering : 0;
        this.rotation.set(0, steer + (side < 0 ? Math.PI : 0), -side * phase);
        this.local.makeRotationFromEuler(this.rotation).setPosition(x, this.radius, b * side);
        if (parent) this.local.premultiply(parent);
        this.mesh.setMatrixAt(index++, this.local);
      }
  }

  commit(count) {
    this.mesh.count = count * 4;
    if (count) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
