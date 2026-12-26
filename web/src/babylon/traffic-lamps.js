import { channel } from './surface-data.js';

// Local lens centres on the six street bodies in metres (+X forward).
// Each entry holds rear and front positions on the positive Z side.
const lenses = {
  hatch: [
    [-1.987, 0.75, 0.49],
    [1.983, 0.57, 0.52],
  ],
  sedan: [
    [-2.244, 0.78, 0.45],
    [2.24, 0.58, 0.5],
  ],
  wagon: [
    [-2.294, 0.79, 0.49],
    [2.295, 0.59, 0.55],
  ],
  suv: [
    [-2.16, 0.88, 0.49],
    [2.16, 0.69, 0.55],
  ],
  pickup: [
    [-2.62, 0.95, 0.73],
    [2.65, 0.77, 0.58],
  ],
  van: [
    [-2.095, 0.72, 0.81],
    [2.198, 0.45, 0.85],
  ],
};

// One unlit instance stream for the whole fleet. Use the final chassis
// transform so grade, suspension and collision rollback also move the lenses.
export function trafficLamps(capacity) {
  const poses = new Float32Array(capacity * 4 * 16);
  const colors = channel(new Float32Array(capacity * 4 * 3), 3);
  const stream = { count: 0, instanceMatrix: { array: poses }, instanceColor: colors };
  function lens(m, point, side, amber) {
    const [x, y, z] = point;
    const k = stream.count++;
    const offset = k * 16;
    for (let j = 0; j < 3; j++) {
      poses[offset + j] = m[j] * 0.034;
      poses[offset + j + 4] = m[4 + j] * 0.068;
      poses[offset + j + 8] = m[8 + j] * (amber ? 0.105 : 0.18);
      poses[offset + j + 12] =
        m[12 + j] + x * m[j] + (y + (amber ? 0.075 : 0)) * m[j + 4] + side * z * m[j + 8];
    }
    poses[offset + 15] = 1;
    colors.setXYZ(k, amber ? 3 : 2, amber ? 0.65 : 0.012, 0.004);
  }
  function update(cars, observer) {
    stream.count = 0;
    for (const car of cars) {
      if (!car.lampPose || !(car.braking || car.indicator) || !lenses[car.model]) continue;
      const m = car.lampPose;
      if ((m[12] - observer.x) ** 2 + (m[14] + observer.y) ** 2 > 48 ** 2) continue;
      const [rear, front] = lenses[car.model];
      if (car.braking) {
        lens(m, rear, -1, false);
        lens(m, rear, 1, false);
      }
      if (car.indicator) {
        lens(m, rear, -car.indicator, true);
        lens(m, front, -car.indicator, true);
      }
    }
  }
  return { stream, update };
}
