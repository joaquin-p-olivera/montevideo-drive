import { wheelRoll, wheelYaw } from '../vehicle-rig.mjs';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { vehicleRotation } from './blocks.js';
import { channel, paint } from './surface-data.js';

// Simulation poses in survey space. One matrix per body is shared by all
// trim, paint, lamp and glass uploads. The four wheel poses remain separate.
function poses(geometry, count) {
  return { geometry, count: 0, instanceMatrix: { array: new Float32Array(16 * count) } };
}
export class Fleet {
  constructor(model, colors) {
    this.axles = model.axles;
    this.districtLod = !!model.districtLod;
    // Share the same thresholds and cap between parked and moving batches.
    this.detailEnter = model.extendedLod ? 31 : this.districtLod ? 24 : 10;
    this.detailExit = model.extendedLod ? 36 : this.districtLod ? 29 : 13;
    if (model.extendedLod && model.detail && model.far) {
      this.priority = new Float32Array(3);
      this.detailIds = new Uint32Array(3);
    }
    this.colors = colors.map(paint);
    const n = colors.length;
    this.distant = new Uint8Array(n);
    this.wheelCount = 0;
    this.batches = [model, model.far, model.far && model.detail].filter(Boolean).map((parts) => {
      const body = poses(parts.paint, n);
      body.instanceColor = channel(new Float32Array(3 * n), 3);
      return { parts, body, plate: channel(new Float32Array(n), 1), used: 0 };
    });
    if (model.running) {
      this.radius = model.running.radius;
      this.wheels = poses(model.running.wheel, n * 4);
    }
    this.pose = new Matrix();
    this.rotation = new Quaternion();
    this.hub = new Matrix();
    this.wheel = new Matrix();
    this.scale = Vector3.One();
    this.center = Vector3.Zero();
  }
  // The first three cars encountered by the simulation may be well
  // behind a fourth car at the camera. Demote only the body instance,
  // preserving its identity, paint and the shared rolling wheel stream.
  reserveDetail(id, d2, previous) {
    const detail = this.batches[2];
    if (!this.priority) return !this.districtLod || detail.used < 3;
    const score = Math.sqrt(d2) - (previous === 2 ? 2 : 0);
    if (detail.used === 3) {
      let worst = 0;
      for (let i = 1; i < 3; i++) if (this.priority[i] > this.priority[worst]) worst = i;
      if (this.priority[worst] <= score) return false;
      const street = this.batches[0];
      const target = street.used++;
      for (const [key, stride] of [
        ['instanceMatrix', 16],
        ['instanceColor', 3],
      ]) {
        const from = detail.body[key].array;
        street.body[key].array.set(from.subarray(worst * stride, (worst + 1) * stride), target * stride);
        from.copyWithin(worst * stride, 2 * stride, 3 * stride);
      }
      street.plate.array[target] = detail.plate.array[worst];
      detail.plate.array[worst] = detail.plate.array[2];
      this.distant[this.detailIds[worst]] = 0;
      this.priority[worst] = this.priority[2];
      this.detailIds[worst] = this.detailIds[2];
      detail.used--;
    }
    this.priority[detail.used] = score;
    this.detailIds[detail.used] = id;
    return true;
  }
  setPose(id, x, y, z, heading, eye, pitch = 0, roll = 0, distance = 0, steering = 0) {
    const previous = this.distant[id];
    const d2 = eye ? (x - eye.x) ** 2 + (y + eye.z) ** 2 + (z - eye.y) ** 2 : 0;
    const far = this.batches.length > 1 && d2 > (previous === 1 ? 48 : 55) ** 2;
    const close =
      eye &&
      this.batches.length > 2 &&
      d2 < (previous === 2 ? this.detailExit : this.detailEnter) ** 2 &&
      this.reserveDetail(id, d2, previous);
    const batch = this.batches[(this.distant[id] = far ? 1 : close ? 2 : 0)];
    const slot = batch.used++,
      c = this.colors[id];
    batch.body.instanceColor.setXYZ(slot, c.r, c.g, c.b);
    batch.plate.array[slot] = 1 + ((id * 23 + this.colors.length) % 127);
    vehicleRotation(this.rotation, roll, heading, pitch);
    Matrix.ComposeToRef(this.scale, this.rotation, this.center.set(x, z, -y), this.pose);
    this.pose.copyToArray(batch.body.instanceMatrix.array, slot * 16);
    if (far || !this.wheels) return;
    const [a, b] = this.axles;
    // Two body batches can have slot zero. Pack their wheels together.
    let k = this.wheelCount;
    this.wheelCount += 4;
    for (const dx of [-a, a])
      for (const side of [-1, 1]) {
        const yaw = wheelYaw(dx, side, steering);
        Matrix.RotationYawPitchRollToRef(yaw, 0, wheelRoll(side, distance, this.radius), this.hub);
        this.hub.setTranslationFromFloats(dx, this.radius, b * side);
        this.hub.multiplyToRef(this.pose, this.wheel);
        this.wheel.copyToArray(this.wheels.instanceMatrix.array, k++ * 16);
      }
  }
  commit() {
    if (this.wheels) this.wheels.count = this.wheelCount;
    this.wheelCount = 0;
    for (const batch of this.batches) {
      batch.body.count = batch.used;
      batch.used = 0;
    }
  }
}
