// All times are simulation seconds. The fixture owns motion, not the pose layer.
export const shots = {
  group: ['Rivera', 45, 0, [0, 1, 2, 3, 4, 5, 6, 7]],
  approach: ['Auto en aproximación', 4, 0, [7]],
  horn: ['Bocina', 3, 2.4, [7, 1, 6]],
  brake: ['Frenada y retroceso', 4, 3.8, [7]],
  dodge: ['Esquiva y carrera', 5, 4.8, [1]],
  recovery: ['Recuperar el paso', 5, 8.1, [1]],
  crossing: ['Cruce peatonal', 8, 10, [7]],
  pass: ['Encuentro en la vereda', 6, 19, [0, 5]],
  bus: ['Llegada del ómnibus', 12, 33, [2, 4, 3]],
};
export const cues = [
  [0, 'Aproximación'],
  [3.3, 'Bocina'],
  [4.85, 'Frenada'],
  [5.7, 'Esquiva'],
  [9.3, 'Recuperación'],
  [11, 'Mirada y cruce'],
  [18, 'El auto retoma la marcha'],
  [20, 'Encuentro'],
  [28, 'Parada de Rivera'],
  [32, 'Llega el ómnibus'],
  [37, 'Apertura de puertas'],
  [40, 'Fila de pasajeros'],
];
export const clamp = (x) => Math.max(0, Math.min(1, x));
export function ramp(t, a, b) {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
}
const pulse = (t, a, b, c, d) => ramp(t, a, b) * (1 - ramp(t, c, d));
// Integrated smoothstep, including the constant-speed segment after the ramp.
function accelerate(t, start, width) {
  const u = clamp((t - start) / width);
  return width * u * u * u * (1 - u * 0.5) + Math.max(t - start - width, 0);
}
function segment(t, start, end, width, speed) {
  return speed * (accelerate(t, start, width) - accelerate(t, end - width, width));
}
export function traffic(t) {
  const car =
    1.12 - 4.8 * (Math.max(0, 4.8 - t) + 0.8 * (1 - clamp((t - 4.8) / 1.6)) ** 2) + 5 * accelerate(t, 18, 2);
  const bus = 1.1 - 4 * (Math.max(0, 33 - t) + 1.75 * (1 - clamp((t - 33) / 3.5)) ** 2);
  return { car, bus, door: ramp(t, 37, 38.25), horn: t >= 3.3 && t < 3.62, brake: t >= 4.8 && t < 18 };
}
const half = Math.PI / 2;
export function pose(id, t, horn = 3.3, side = -1) {
  let x,
    z,
    yaw = 0,
    travel = 0,
    blend = 0,
    turn,
    lean = 0,
    run = 0;
  const delay = [0.4, 0.19, 0.43, 0.34, 0.57, 0.25, 0.29, 0.11][id];
  const startle =
    pulse(t - delay - horn, 0, 0.18, 0.28, 1.12) * (id === 7 ? 1 : id === 1 ? 0.78 : id === 6 ? 0.56 : 0.24);
  turn = side * startle * 0.96;
  if (id === 7) {
    const forward = segment(t, -0.5, 2.63, 0.45, 1.02);
    const back = segment(t, 5, 6.28, 0.28, 0.88);
    const walk = 1.12 * accelerate(t, 12.34, 0.62) + 0.63 * accelerate(t, 13.4, 0.8);
    x = 4.42;
    travel = forward - back + walk;
    z = 0.31 + travel;
    blend = 1 - ramp(t, 2.18, 2.63) + pulse(t, 5, 5.28, 6, 6.28) + ramp(t, 12.34, 12.96);
    turn +=
      -0.98 * pulse(t, 1.45, 2.25, 3.2, 3.65) -
      0.91 * pulse(t, 4.3, 4.98, 6.8, 8.2) -
      1.1 * pulse(t, 10, 10.48, 10.85, 11.42) +
      1.05 * pulse(t, 11.25, 11.84, 12, 12.62);
    lean = -0.28 * pulse(t, 4.87, 5.14, 5.55, 6.45);
  } else if (id === 1) {
    const d = 3.06 * accelerate(t, 5.65, 0.54) - 1.86 * accelerate(t, 9.1, 1.05);
    const angle = 1.82;
    x = 5.54 + d * Math.sin(angle);
    z = 2.71 + d * Math.cos(angle);
    yaw = -0.56 + (angle + 0.56) * ramp(t, 5.06, 5.96);
    turn += -0.67 * pulse(t, 2.38, 2.98, 5.23, 5.78) + 0.71 * pulse(t, 9.8, 10.52, 10.9, 11.54);
    lean = -0.2 * pulse(t, 4.95, 5.2, 5.34, 5.65);
    travel = d;
    blend = ramp(t, 5.65, 6.19);
    run = blend * (1 - ramp(t, 9.1, 10.15));
  } else if (id === 0 || id === 5) {
    const side = id === 0 ? 1 : -1;
    const offset = pulse(t, 20.4, 21.88, 22.34, 23.9);
    x = side * (t - 22) * 1.22;
    z = 1.64 + side * 0.45 * offset;
    yaw =
      half * side - 0.34 * pulse(t, 20.28, 20.74, 21.34, 21.92) + 0.32 * pulse(t, 22.3, 22.82, 23.4, 23.94);
    turn = 0.67 * pulse(t, 21.2, 21.93, 22.11, 22.71);
    travel = t * 1.22;
    blend = 1;
  } else if (id === 6) {
    x = 2.85;
    z = 0.79;
    yaw = 0.23;
    turn -= 0.64 * pulse(t, 4.71, 5.27, 6.02, 7.3) + 0.69 * pulse(t, 32, 33.2, 36.6, 39);
  } else {
    const [sx, sz, ex, ez, start] = {
      2: [1.05, 0.12, 1.1, 2.68, 37.36],
      4: [-0.16, 0.31, 0.91, 1.78, 38.28],
      3: [-1.18, 0.06, 0.22, 1.09, 39.44],
    }[id];
    const length = Math.hypot(ex - sx, ez - sz),
      end = start + length / 1.06 + 0.47;
    const d = segment(t, start, end, 0.47, 1.06);
    travel = d;
    blend = pulse(t, start, start + 0.47, end - 0.47, end);
    x = sx + ((ex - sx) * d) / length;
    z = sz + ((ez - sz) * d) / length;
    turn -= 0.89 * pulse(t - delay, 31.85, 32.7, 34.05, 36.56);
    yaw =
      -0.39 * pulse(t - delay, 32.36, 33.26, 34.11, 36.85) +
      Math.atan2(ex - sx, ez - sz) * pulse(t, start - 0.53, start + 0.1, end - 0.36, end + 0.43);
  }
  return { x, z, yaw, travel, blend, turn, lean, run, startle };
}
