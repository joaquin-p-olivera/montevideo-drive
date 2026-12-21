// Original Montevideo Drive body kit, built on the project's full-size sedan
// loft. Rebuild from web/ with node tools/babylon/hero.mjs. Y up, +X forward.
import * as T from 'three';
import { writeFile } from 'node:fs/promises';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { shell } from '../coachwork/shell.mjs';
import { Workshop, vec, steps, mix, sin, cos, PI, dark, seal, chrome, satin } from '../coachwork/mesh.mjs';
import { CAR_TYPES } from '../../src/carmodels.js';

const shop = new Workshop(true),
  car = CAR_TYPES.sedan;
const face = shell(shop, 'sedan', car);
const white = 0xffffff,
  carbon = 0x24282e;
const ribbon = (sign, key, color, side, start, end, low, high, lift, sweep = 0, lean = 0) => {
  shop.patch(key, color, 24, 3, [sign, 0, 0], (u, v) => {
    const f = mix(start, end, u) * (1 + lean * (v - 0.5));
    return face(sign, side * f, mix(low, high, v) + sweep * f * f, lift);
  });
};

// Deep central intake, horizontal fins and a perimeter extending below the plate.
// Leave the existing plate surface free in the centre of both bumpers.
for (const s of [-1, 1]) {
  const nose = s > 0;
  ribbon(s, 'trim', carbon, 1, -1, 1, 0.002, 0.135, 0.014, 0.001);
  for (const side of [-1, 1]) {
    const strip = (...args) => ribbon(s, ...args.slice(0, 2), side, ...args.slice(2));
    if (nose) {
      strip('trim', satin, 0, 0.537, 0.102, 0.571, 0.018, 0.008, -0.18);
      strip('trim', seal, 0, 0.514, 0.12, 0.553, 0.021, 0.008, -0.17);
      for (let i = 0; i < 5; i++) {
        const y = 0.164 + 0.067 * i;
        strip('trim', 0x3c454f, 0, 0.538 - i * 0.015, y, y + 0.015, 0.026, 0.009);
      }
      strip('trim', dark, 0, 0.448, 0.612, 0.739, 0.021, 0, 0.13);
      strip('chrome', chrome, 0, 0.449, 0.683, 0.699, 0.024);
      strip('trim', seal, 0.612, 0.889, 0.144, 0.486, 0.018, 0.049, 0.064);
      strip('chrome', satin, 0.679, 0.835, 0.242, 0.26, 0.022, 0.051);
      strip('front', 0xd8ecff, 0.698, 0.821, 0.272, 0.299, 0.028, 0.058);
    } else {
      strip('trim', seal, 0, 0.907, 0.024, 0.182, 0.022, 0.032, -0.04);
      strip('trim', dark, 0, 0.506, 0.298, 0.56, 0.014, 0.002, 0.1);
      strip('trim', seal, 0, 0.416, 0.652, 0.716, 0.021, 0.009);
      strip('chrome', chrome, 0, 0.415, 0.663, 0.685, 0.025, 0.009);
      strip('rear', 0xcb1317, 0.72, 0.895, 0.236, 0.269, 0.023, 0.036);
      if (side === 1) {
        const crest = face(-1, 0, 0.764, 0.016);
        shop.oval('chrome', chrome, crest, 0.019, 0.045, 0.058, 0, 20);
        shop.oval('trim', dark, crest.add(vec(-0.007, 0, 0)), 0.017, 0.034, 0.043, 0, 20);
      }
      // Elliptical polished exhaust sleeves with recessed inner walls.
      for (const k of [0.635, 0.786]) {
        const p = face(-1, k * side, 0.099, 0.038);
        for (const [r, color] of [
          [1, chrome],
          [0.83, seal],
        ]) {
          shop.add(
            'chrome',
            new T.CylinderGeometry(r, r, 0.083, 32, 1)
              .rotateZ(PI / 2)
              .scale(1, 0.042, 0.052)
              .translate(p.x - (r === 1 ? 0 : 0.002), p.y, p.z),
            color
          );
        }
      }
      for (const f of [0.15, 0.315, 0.47]) {
        const p = face(-1, side * f, 0.053, 0.012);
        shop.add(
          'trim',
          new T.BoxGeometry(0.15, 0.098, 0.014).rotateZ(0.18).translate(p.x + 0.05, p.y - 0.033, p.z),
          dark
        );
      }
    }
    // The running light connects to the return moulded into the fender.
    const lens = (key, color, left, right, y0, y1, lift) => {
      shop.patch(key, color, 22, 3, [s, 0, 0], (u, v) => {
        const t = mix(left, right, u);
        // Map each LED into its own sub-band. At the quarter panel match
        // the sweep, height, thickness and offset of the original side lens.
        const band = mix(y0, y1, v);
        const rise = (nose ? 0.66 : 0.7) + (nose ? 0.084 : 0.108) * t - 0.022 * sin(t * PI);
        const depth = (0.75 + 0.36 * sin(t * PI)) * 0.84 * (nose ? 0.202 : 0.229);
        return face(s, side * mix(nose ? 0.396 : 0.376, 1, t), rise + (band - 0.52) * depth, lift);
      });
    };
    lens('trim', seal, 0, 1, 0, 1, 0.016);
    lens('trim', nose ? 0x253044 : 0x550918, 0.017, 0.983, 0.065, 0.924, 0.022);
    const key = nose ? 'front' : 'rear';
    lens(key, nose ? white : 0xff271a, 0.033, 1, 0.65, 0.79, 0.031);
    lens(key, nose ? 0xb8dcff : 0xea1418, 0.045, 0.089, 0.19, 0.734, 0.038);
    if (nose) {
      for (let i = 0; i < 3; i++) {
        const t = 0.228 + i * 0.201;
        const p = face(1, side * mix(0.396, 1, t), 0.631 + 0.064 * t - 0.013 * sin(t * PI), 0.034);
        shop.oval('chrome', chrome, p, 0.015, 0.027, 0.046);
        shop.oval('front', 0xafcdff, p.add(vec(0.005, 0, 0)), 0.014, 0.019, 0.032);
      }
      lens('trim', 0xe69848, 0.853, 0.945, 0.277, 0.614, 0.039);
    } else {
      lens('trim', 0xe4d4b3, 0.805, 0.945, 0.234, 0.53, 0.033);
      lens('chrome', chrome, 0.05, 0.92, 0.82, 0.861, 0.031);
      for (let i = 0; i < 5; i++)
        lens('rear', 0xea1e24, 0.146 + i * 0.126, 0.221 + i * 0.126, 0.17, 0.408, 0.035);
    }
    const plate = face(s, 0, nose ? 0.438 : 0.453, nose ? 0.035 : 0.021);
    if (side === 1)
      shop.add('trim', new T.BoxGeometry(0.017, 0.148, 0.536).translate(plate.x, plate.y, 0), seal);
  }
  // A shaped blade on the trunk and a lower splitter around the nose.
  const blade = (u, v) => {
    const f = (2 * u - 1) * (nose ? 0.964 : 0.935);
    const p = face(s, f, nose ? 0.013 : 0.975, 0.013);
    p.x += s * (v * (nose ? 0.118 : 0.129) - 0.073) * (1 - 0.53 * f * f);
    p.y += (nose ? -0.028 : 0.009) + v * (nose ? 0.014 : 0.067) * (1 - 0.68 * f * f);
    return p;
  };
  for (const [side, key] of [
    [1, nose ? 'trim' : 'paint'],
    [-1, 'trim'],
  ]) {
    shop.patch(key, key === 'paint' ? white : carbon, 44, 5, [0, side, 0], (u, v) => {
      const p = blade(u, v);
      if (side < 0) p.y -= 0.023;
      return p;
    });
  }
  shop.patch('trim', carbon, 44, 1, [s, 0, 0], (u, v) => {
    const p = blade(u, 1);
    p.y -= 0.023 * v;
    return p;
  });
  for (const u of [0, 1])
    shop.patch('trim', carbon, 5, 1, [0, 0, u ? 1 : -1], (v, h) => {
      const p = blade(u, v);
      p.y -= 0.023 * h;
      return p;
    });
}

// A panoramic panel follows the compound curvature of the original canopy.
// The backlight is laid farther back and the roof tapers into the rear glass.
shop.patch('roof', 0x16202b, 36, 32, [0, 1, 0], (u, v) => {
  const f = (2 * v - 1) * 0.883;
  return vec(
    mix(-0.79, 0.27, u) + (2 * u - 1) * 0.062 * (1 - f * f),
    car.H - 0.194 * (u - 0.55) ** 2 - 0.052 * f * f + 0.004,
    (car.W / 2 - 0.24) * f
  );
});
for (const s of [-1, 1]) {
  // Rolled end caps close the rocker against the two arch liners.
  for (const axle of [-1, 1]) {
    const lip = vec(axle * (car.wb / 2 - car.r - 0.054), car.r, s * 0.876);
    shop.tube('trim', carbon, 0.019, [
      lip,
      vec(axle * 0.934, 0.239, s * 0.844),
      vec(axle * 0.928, 0.182, s * 0.8),
    ]);
  }
  shop.tube(
    'trim',
    carbon,
    0.019,
    steps(20).map((u) =>
      vec(mix(-0.95, 0.95, u), 0.184 + 0.009 * cos(2 * PI * u), s * (0.794 + 0.031 * sin(PI * u)))
    )
  );
  shop.tube(
    'chrome',
    satin,
    0.004,
    steps(20).map((u) =>
      vec(mix(-0.95, 0.95, u), 0.196 + 0.009 * cos(2 * PI * u), s * (0.81 + 0.031 * sin(PI * u)))
    )
  );
}
for (const parts of shop.parts.values()) {
  for (const g of parts) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i);
      const v = T.MathUtils.smoothstep(y, 0.965, 1.47);
      p.setXYZ(i, x - (0.096 - 0.076 * x) * v, y - (0.071 - 0.026 * x) * v, z * (1 - 0.033 * v));
    }
    g.computeVertexNormals();
  }
}

// Forged ten spoke wheel, vented discs and tyre grooves in axle space.
// The machined lip and rubber stay concentric at all steering angles.
const r = car.r;
const profile = [
  [0.761, -0.075],
  [0.866, -0.104],
  [0.959, -0.092],
  [0.996, -0.067],
  [1, -0.058],
  [1, -0.047],
  [0.986, -0.045],
  [0.986, -0.042],
  [1, -0.04],
  [1, -0.005],
  [0.986, -0.003],
  [0.986, 0.003],
  [1, 0.005],
  [1, 0.04],
  [0.986, 0.042],
  [0.986, 0.045],
  [1, 0.047],
  [1, 0.058],
  [0.996, 0.067],
  [0.96, 0.092],
  [0.886, 0.101],
  [0.824, 0.102],
  [0.762, 0.088],
];
const turn = (key, color, a, b) =>
  shop.patch(key, color, 72, 1, false, (u, v) => {
    const distance = r * mix(a[0], b[0], v);
    return vec(distance * cos(2 * PI * u), distance * sin(2 * PI * u), mix(a[1], b[1], v));
  });
for (let i = 1; i < profile.length; i++) turn('tyre', 0x1a1d20, profile[i - 1], profile[i]);
turn('alloy', chrome, [0.762, 0.088], [0.731, 0.095]);
turn('alloy', 0x434954, [0.731, 0.095], [0.731, 0.025]);
for (const [radius, z, c] of [
  [0.76, 0.03, dark],
  [0.598, 0.047, satin],
  [0.298, 0.049, seal],
  [0.2, 0.095, satin],
  [0.1, 0.098, dark],
])
  shop.add('alloy', new T.CircleGeometry(radius * r, 64).translate(0, 0, z), c);
for (let i = 0; i < 30; i++) {
  const a = (2 * PI * i) / 30;
  shop.add('alloy', new T.CircleGeometry(0.005, 8).translate(0.162 * cos(a), 0.162 * sin(a), 0.048), seal);
}
for (let i = 0; i < 10; i++) {
  const a = (2 * PI * i) / 10;
  const spoke = (u, v, d) => {
    const fraction = mix(0.17, 0.751, u),
      theta = a + 0.165 * u + (v - 0.5) * mix(0.382, 0.084, u);
    return vec(r * fraction * cos(theta), r * fraction * sin(theta), 0.093 - 0.014 * sin(u * PI) - d);
  };
  shop.patch('alloy', chrome, 9, 1, [0, 0, 1], (u, v) => spoke(u, v, 0));
  for (const side of [0, 1]) {
    shop.patch('alloy', 0x505966, 9, 1, !!side, (u, v) => spoke(u, side, 0.019 * v));
  }
  if (i % 2 === 0)
    shop.add(
      'alloy',
      new T.CylinderGeometry(0.008, 0.008, 0.007, 6)
        .rotateX(PI / 2)
        .translate(0.046 * cos(a), 0.046 * sin(a), 0.098),
      chrome
    );
}

// Workshop supplies grouped primitives with normalized vertex colors.
const model = shop.finish();
for (const mesh of model.children) {
  mesh.geometry.deleteAttribute('_doorjoints');
  if (mesh.name === 'paint') mesh.material.color.set(0xb74513);
}
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
const binary = await new GLTFExporter().parseAsync(model, { binary: true });
await writeFile('public/models/hero-sedan.glb', new Uint8Array(binary));
console.log(
  'GT sedan',
  binary.byteLength,
  'bytes',
  model.children.map((m) => m.name)
);
