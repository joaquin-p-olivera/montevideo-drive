// Fit the window frames to the roof, belt line and bonded screens of the shell.
// x is a station along the body, v goes from waist to roof.
import { mix, vec, chrome, seal } from '../../web/tools/coachwork/mesh.mjs';

export function glazing(shop, spec, car, lod) {
  const { foot, crown, waist, rake } = spec;
  const { H, L, W, wb } = car;
  const end = L / 2 - 0.165;
  const edge = (k, v) => mix(foot[k], crown[k], v) + (k ? 1 : -1) * 0.06 * Math.sin(Math.PI * v);
  const white = 0xffffff;
  const base = (x) =>
    waist -
    0.042 * x -
    0.122 * Math.max(0, x / end) ** 4 -
    0.063 * Math.max(0, -x / end) ** 4 +
    0.021 * Math.exp(-(((x - wb / 2) / 0.35) ** 2));
  const shoulder = (x) =>
    W / 2 - 0.085 * (x / end) ** 10 - 0.073 + 0.021 * Math.exp(-(((Math.abs(x) - wb / 2) / 0.46) ** 2));
  for (const side of [-1, 1]) {
    const point = (x, v) => {
      const u = (x - edge(0, v)) / (edge(1, v) - edge(0, v));
      const swell = 0.036 * Math.sin(Math.PI * v);
      const y = mix(base(x), H - 0.052 - 0.194 * (u - 0.55) ** 2, v) + swell;
      const z = mix(shoulder(x), W / 2 - rake, v) + swell;
      return vec(x, y, side * z);
    };
    const span = (key, color, lo, hi, from, to, width, height) =>
      shop.patch(key, color, width, height, [0, 0, side], (u, q) => {
        const v = mix(lo, hi, q);
        return point(mix(from(v), to(v), u), v);
      });
    const a = (v) => edge(1, v),
      c = (v) => edge(0, v);
    const b = (v) => -0.21 - 0.057 * v;
    // The short fixed trim ahead of the C pillar and the mirror sail have
    // separate straight edges. Keep the B pillar constant in physical width.
    const rear = (v) => c(v) + 0.202 + 0.062 * (1 - v) ** 3;
    const front = (v) => a(v) - 0.095;
    const band = (key, color, lo, hi) => span(key, color, lo, hi, c, a, 32, 1);
    band('paint', white, 0, 0.044);
    band('body', chrome, 0.044, 0.068);
    band('body', seal, 0.068, 0.105);
    band('body', seal, 0.9, 0.939);
    band('paint', white, 0.939, 1);
    const pieces = [
      ['paint', white, c, 4],
      ['body', seal, (v) => rear(v) - 0.026, 2],
      ['body', 0x212329, rear, 4],
      ['glass', 0xa7bdc6, (v) => rear(v) + 0.027 + 0.139 * Math.max(0, 1 - 1.86 * v), 12],
      ['body', 0x141619, (v) => b(v) - 0.066, 3],
      ['glass', 0xa7bdc6, (v) => b(v) + 0.066, 14],
      ['body', seal, (v) => front(v) - 0.027 - 0.188 * Math.max(0, 1 - 2.8 * v), 4],
      ['paint', white, front, 2],
    ];
    for (let i = 0; i < pieces.length; i++) {
      const [key, color, left, n] = pieces[i];
      span(key, color, 0.105, 0.9, left, pieces[i + 1]?.[2] ?? a, n, [16, 8, 4][lod]);
    }
  }
}
