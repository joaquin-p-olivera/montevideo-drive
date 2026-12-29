// Convert the rebased WebGPU eye to survey east/north/height. Three rays
// approximate a soft transition when crossing a roof or balcony silhouette.
export function shade(ground, eye, axis) {
  const [dx, up, dz] = axis;
  const span = Math.max(0.001, Math.hypot(dx, dz));
  let total = 0;
  for (const side of [-1, 0, 1]) {
    let blocked = 0;
    for (let d = 2; d <= 60 && blocked < 1; d += 2) {
      const width = (side * (0.72 + d * 0.021)) / span;
      const roof = ground.roofAt(eye.x - 116 + d * dx + width * dz, 188 - eye.z - d * dz + width * dx);
      const t = Math.max(0, Math.min(1, (roof - 15 - eye.y - d * up) / 2.8));
      blocked = Math.max(blocked, t * t * (3 - 2 * t));
    }
    total += blocked * (side === 0 ? 0.5 : 0.25);
  }
  return total;
}

export function eyeResponse(ground, lift = 0.245) {
  let gain = 1,
    previous;
  return (eye, sun, clock, cloud) => {
    const cut =
      !previous ||
      clock < previous.time ||
      // Menu changes can relight a stationary shot while simulation is paused.
      (clock === previous.time && (cloud !== previous.cloud || sun.hour !== previous.hour)) ||
      Math.hypot(eye.x - previous.x, eye.y - previous.y, eye.z - previous.z) > 6;
    const dt = cut ? 0 : Math.min(0.2, clock - previous.time);
    previous = { x: eye.x, y: eye.y, z: eye.z, time: clock, hour: sun.hour, cloud };
    const direct = Math.min(1, Math.max(0, (sun.elevation - 0.025) * 5)) * (1 - cloud);
    const target = 1 + (direct > 0 ? lift * direct * shade(ground, eye, sun.axis) : 0);
    // Faster recovery when emerging into sunlight. Never integrate twice
    // while the same frame is submitted for a mirror or screenshot.
    gain = cut ? target : target + (gain - target) * Math.exp(-dt * (target < gain ? 4.2 : 1.9));
    return gain;
  };
}
