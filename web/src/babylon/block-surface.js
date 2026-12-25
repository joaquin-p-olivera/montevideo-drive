import { Constants, RawTexture, Texture } from '@babylonjs/core';
import { solanoStation } from '../solano.js';

// Local repair history is illustrative. Keep the gutters and tree shadows
// tied to the IM curb segments and inventory rather than to texture repeats.
// One mask spans 128 x 96 metres. Every material shares its mip chain.
export function streetField(city, props, volume = false) {
  const width = 2048,
    height = 1536;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(16, 0, 0, 16, -512, 896);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(32, -56, 128, 96);
  let seed = 4247;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  function line(points, w, color) {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  function stain(x, y, r, ratio, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(r, r * ratio);
    const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    fill.addColorStop(0, 'rgba(22,17,10,' + alpha + ')');
    fill.addColorStop(1, 'rgba(22,17,10,0)');
    ctx.fillStyle = fill;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  // Each curb quad has two heights at each endpoint. Project its longest
  // horizontal edge once, even when the mesh repeats an edge per triangle.
  const { curb_pos: p, curb_idx: idx } = city.arrays;
  const seen = new Set();
  const station = (i) => solanoStation(p[3 * i], p[3 * i + 1]);
  const edges = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i];
    if (p[3 * a] < -202 || p[3 * a] > 0 || p[3 * a + 1] < 102 || p[3 * a + 1] > 285) continue;
    const v = station(a);
    if (v[0] < 29 || v[0] > 163 || v[1] < -59 || v[1] > 43) continue;
    let end = v;
    for (let j = 1; j < 3; j++) {
      const b = station(idx[i + j]);
      if (Math.hypot(v[0] - b[0], v[1] - b[1]) > 0.02) end = b;
    }
    if (end === v) continue;
    const k = [v.join(), end.join()].sort().join('/');
    if (seen.has(k)) continue;
    seen.add(k);
    edges.push([v, end]);
  }
  ctx.lineCap = 'round';
  // Kerb faces already receive contact, soil and joint darkening. Keep
  // this extra layer translucent even where corner segments converge.
  for (const [w, tint] of [
    [0.72, '#79664810'],
    [0.38, '#4d412a1e'],
    [0.16, '#32291333'],
    [0.076, '#1a171248'],
  ]) {
    ctx.beginPath();
    for (const [a, b] of edges) {
      ctx.moveTo(...a);
      ctx.lineTo(...b);
    }
    ctx.lineWidth = w;
    ctx.strokeStyle = tint;
    ctx.stroke();
  }
  for (const [x, y, , , r] of props.trees) {
    const [s, t] = solanoStation(x, y);
    if (s < 28 || s > 164 || t < -60 || t > 44) continue;
    stain(s, t, Math.min(5.8, r * 0.64), 1, 0.39);
    stain(s, t, 0.89, 1, 0.64);
  }
  for (const [a, b] of [
    [
      [94, -42],
      [94, -11],
    ],
    [
      [94, -11],
      [84, -11],
    ],
    [
      [128, -34],
      [128, -16.5],
    ],
    [
      [128, -16.5],
      [144, -11.7],
    ],
    [
      [92, 15],
      [80, 14],
    ],
    [
      [124, 13],
      [121.5, 31],
    ],
  ]) {
    for (const [w, alpha] of [
      [3.7, '#20190d29'],
      [1.48, '#18140854'],
      [0.49, '#18140599'],
    ])
      line([a, b], w, alpha);
  }
  // Utility cuts, bitumen seals and rubber deposits along both traffic axes.
  function carriageway(x, y, angle, start, end, lanes) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    for (const lane of lanes) {
      for (const tire of [-0.77, 0.77]) {
        const path = [];
        for (let u = start; u <= end; u += 0.6)
          path.push([u, lane + tire + 0.085 * Math.sin(u * 0.53) + 0.035 * random()]);
        line(path, 0.69, '#1a160d09');
        line(path, 0.32, '#1512140c');
      }
      for (let i = 0; i < 35; i++)
        stain(
          start + (end - start) * random(),
          lane + random() - 0.5,
          random() * 0.92 + 0.17,
          0.24 + 0.53 * random(),
          0.08 + random() * 0.34
        );
    }
    for (let i = 0; i < 11; i++) {
      const a = start + (end - start - 6) * random(),
        b = lanes[Math.floor(random() * lanes.length)] + random() - 0.5;
      const w = 1 + 4.8 * random(),
        h = 0.28 + 1.04 * random();
      const path = [
        [a, b],
        [a + 0.1, b - h],
        [a + w, b - h + 0.08],
        [a + w - 0.04, b + 0.02],
        [a, b],
      ];
      line(path, 0.078, '#241f1b7b');
      ctx.fillStyle = i % 3 ? '#29283135' : '#36312b25';
      ctx.fill();
    }
    for (const offset of [-3.26, 2.95]) {
      const path = [];
      let pos = offset;
      for (let u = start; u < end; u += 0.16) {
        pos += (random() - 0.5) * 0.12 + (offset - pos) * 0.08;
        path.push([u, pos]);
      }
      line(path, 0.105, '#48383245');
      line(path, 0.035, '#130f11ab');
    }
    ctx.restore();
  }
  carriageway(106.8, 0, 1.65, -55, 38, [-4.15, -1.52, 1.54, 4.08]);
  carriageway(106, -0.74, 0, -73, 53, [-2.6, 0, 2.6]);
  // Drain spacing is illustrative. Bake slots at the same resolution as
  // the gutter, so the far view filters them away without decal aliasing.
  for (const [s, t, angle] of [
    [103.96, -20, 1.65],
    [85, -5.32, 0],
    [64, 4.35, 0],
  ]) {
    ctx.save();
    ctx.translate(s, t);
    ctx.rotate(angle);
    ctx.fillStyle = '#564e41';
    ctx.fillRect(-0.54, -0.22, 1.08, 0.44);
    ctx.fillStyle = '#0e0c0b';
    for (let i = -0.45; i <= 0.46; i += 0.15) ctx.fillRect(i, -0.17, 0.085, 0.34);
    ctx.restore();
  }
  if (volume) {
    // Irregular sediment follows the recorded curb instead of a repeating
    // stripe. Sparse joints break up long sidewalk runs. Keep the same R8.
    for (const [[x, y], [u, v]] of edges) {
      const length = Math.hypot(u - x, v - y);
      const nx = (v - y) / length,
        ny = (x - u) / length;
      for (let station = random() * 0.45; station < length; station += 0.29 + random() * 0.49) {
        const a = x - ny * station,
          b = y + nx * station;
        stain(a, b, 0.21 + random() * 0.65, 0.63 + random() * 0.67, 0.14 + 0.32 * random());
        if (random() < 0.16) {
          const across = [
            [-1.3, -0.08],
            [-0.31, 0],
            [0.39, 0.04],
            [1.6, 0.05],
          ];
          line(
            across.map(([d, s]) => [a + d * nx - s * ny, b + d * ny + s * nx]),
            0.044,
            '#382f2572'
          );
        }
      }
    }
    for (const [a, b] of [
      [96, -10],
      [106, -24],
      [116, 4],
      [90, 1],
    ]) {
      stain(a, b, 2.8, 0.63, 0.26);
      ctx.save();
      ctx.translate(a, b);
      ctx.rotate(0.09);
      line(
        [
          [-1.6, -0.62],
          [-1.51, 0.58],
          [1.63, 0.64],
          [1.57, -0.58],
          [-1.6, -0.62],
        ],
        0.074,
        '#2c2422ae'
      );
      ctx.fillStyle = '#17191f48';
      ctx.fill();
      for (let j = 0; j < 62; j++)
        stain(random() * 3 - 1.5, random() - 0.5, 0.15 + random() * 0.29, 0.46, 0.19);
      ctx.restore();
    }
  }
  const rgba = ctx.getImageData(0, 0, width, height).data;
  canvas.width = 0;
  // The wear field only needs transmission. R8 keeps the mip chain at 4 MiB.
  const bytes = new Uint8Array(width * height);
  for (let i = 0; i < bytes.length; i++) bytes[i] = rgba[i * 4 + 1];
  return { bytes, width, height };
}
export function blockSurface(scene, pilot) {
  const { bytes, width, height } = streetField(pilot.city, pilot.props, pilot.volume);
  const texture = RawTexture.CreateRTexture(
    bytes,
    width,
    height,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
    Constants.TEXTURETYPE_UNSIGNED_BYTE
  );
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.gammaSpace = false;
  texture.anisotropicFilteringLevel = 4;
  return texture;
}

export const blockWear = `
 let surveyDelta: vec2f = vec2f(localMetres.x+33.72234,-localMetres.y-116.12997);
 let blockMetres: vec2f = vec2f(dot(surveyDelta,vec2f(-.59271852,.80540968)), dot(surveyDelta,vec2f(.80540968,.59271852)));
 let blockUV: vec2f = (blockMetres-vec2f(32.,-56.))/vec2f(128.,96.);
 let edgeDistance: vec2f = min(blockUV,vec2f(1.)-blockUV);
 let patchWeight: f32 = smoothstep(0.,.07,min(edgeDistance.x,edgeDistance.y));
 let roadBed: vec3f = vec3f(textureSample(blockWearMap,blockWearMapSampler,blockUV).r);
 let bedTint: vec3f = mix(vec3f(1.),roadBed,patchWeight);
 finalDiffuse *= bedTint;
 #ifdef REFLECTION
 finalIrradiance *= bedTint;
 finalRadianceScaled *= mix(vec3f(1.),bedTint,.46);
 #endif
`;
