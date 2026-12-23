import { greens } from '../coastal-cover.js';
import { gardenAt } from '../verge-grass.js';

// Traced on the IM orthophoto in metres from the NW corner of the
// 1100 x 1000 export. The y origin here is the 120 m northing.
// Allow the turf to run under the raised street meshes at their edges.
// Keep the paved walks between the lawns and along the cemetery wall.
const islands = [
  [
    [113, 133],
    [168, 93],
    [337, 292],
    [289, 352],
    [243, 438],
    [212, 428],
    [245, 349],
  ],
  [
    [200, 510],
    [229, 505],
    [223, 620],
    [207, 620],
    [210, 557],
  ],
  [
    [224, 526],
    [226, 458],
    [245, 394],
    [268, 351],
    [321, 303],
    [338, 300],
    [354, 278],
    [413, 262],
    [479, 214],
    [568, 189],
    [580, 196],
    [478, 255],
    [400, 313],
    [335, 374],
    [282, 435],
    [247, 490],
    [232, 544],
  ],
  [
    [333, 287],
    [457, 207],
    [571, 179],
    [564, 193],
    [444, 243],
    [362, 283],
  ],
  [
    [443, 168],
    [458, 151],
    [501, 144],
    [541, 149],
    [575, 176],
    [458, 221],
  ],
  [
    [496, 131],
    [522, 108],
    [563, 92],
    [624, 164],
    [583, 178],
    [555, 150],
  ],
  [
    [31, 116],
    [122, 57],
    [152, 93],
    [54, 159],
  ],
  [
    [0, 104],
    [0, 0],
    [81, 0],
    [125, 58],
    [47, 100],
  ],
  [
    [102, 45],
    [149, 97],
    [166, 80],
    [120, 31],
  ],
  [
    [148, 106],
    [182, 80],
    [345, 277],
    [331, 286],
  ],
  [
    [0, 128],
    [30, 119],
    [50, 154],
    [0, 189],
  ],
  [
    [333, 294],
    [338, 285],
    [347, 292],
    [341, 302],
    [332, 300],
  ],
];
const walks = [
  [
    [41, 96],
    [105, 68],
    [115, 76],
    [135, 58],
  ],
  [
    [104, 121],
    [109, 96],
    [118, 78],
  ],
  [
    [102, 95],
    [65, 63],
  ],
  [
    [341, 321],
    [359, 316],
    [367, 282],
    [406, 278],
    [443, 267],
    [456, 251],
  ],
  [
    [395, 276],
    [420, 254],
    [451, 244],
    [531, 206],
  ],
  [
    [352, 282],
    [410, 249],
    [447, 222],
  ],
  [
    [501, 128],
    [535, 140],
    [563, 147],
    [579, 168],
  ],
  [
    [581, 128],
    [561, 139],
    [546, 140],
  ],
  [
    [263, 139],
    [324, 106],
  ],
  [
    [245, 351],
    [172, 240],
    [110, 141],
  ],
];

export function openSpace(ctx) {
  ctx.save();
  ctx.translate(0, 380);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  function path(points) {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
  }
  for (const ring of greens) {
    path(ring.map(([x, y]) => [550 + x, 120 - y]));
    ctx.closePath();
    ctx.fill();
  }
  for (const ring of islands) {
    path(ring);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.strokeStyle = '#ff0000';
  ctx.lineWidth = 3;
  for (const line of walks) {
    path(line);
    ctx.stroke();
  }
  ctx.restore();
}

// Vegetation can be straw coloured in summer. Blue falls away in
// these patches even where green alone would miss the grass entirely.
export function vegetation(r, g, b) {
  return g > 40 && g > r * 0.83 && g > b * 1.16 && r + g > 2 * b + 25;
}

// One north-first texture, shared by streamed roofs and open ground.
// RGB stores a bounded mineral tint and sky access, alpha stores turf.
// Do not copy the aerial image onto walls, yards or moving objects.
export function surfaceField(ground, pixels, zones) {
  const { nx, ny, w, h, cell, roofTop, flags } = ground;
  const data = new Uint8Array(w * h * 4);
  // Require a majority at approximately the same elevation. A red
  // parked car, neighbouring gable or tree should not stain the slab.
  function tileAt(i, j, level) {
    let votes = 0,
      count = 0;
    for (let y = Math.max(0, j - 1); y <= Math.min(ny - 1, j + 1); y++)
      for (let x = Math.max(0, i - 1); x <= Math.min(nx - 1, i + 1); x++) {
        const k = y * nx + x;
        if (Math.abs(roofTop[k] - level) > 1.25) continue;
        count++;
        const r = pixels[4 * k];
        if (r > 83 && r > pixels[4 * k + 1] * 1.19 && r > pixels[4 * k + 2] * 1.17) votes++;
      }
    return votes >= 2 && votes > count * 0.56;
  }
  const tints = new Uint8Array(nx * ny * 3);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const r = pixels[4 * k],
        g = pixels[4 * k + 1],
        b = pixels[4 * k + 2];
      const level = roofTop[k];
      let blocked = 0;
      if (level) {
        for (const offset of [-nx, nx, 1, -1]) {
          if ((offset === 1 && i === nx - 1) || (offset === -1 && !i)) continue;
          const rise = roofTop[k + offset] - level;
          if (rise > 1) blocked += Math.min(0.13, rise * 0.024);
        }
      }
      const shade = 1 - blocked;
      const value = Math.min(214, Math.max(76, (r + 2 * g + b) * 0.25));
      const tile = level && tileAt(i, j, level);
      const neutral = vegetation(r, g, b) || !level || value < 83;
      const energy = neutral ? 136 : Math.min(225, 45 + 0.84 * value);
      tints[3 * k] = shade * energy * (tile ? 1.09 : 1);
      tints[3 * k + 1] = shade * energy * (tile ? 0.65 : 0.97);
      tints[3 * k + 2] = shade * energy * (tile ? 0.49 : 0.92);
    }
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = Math.floor(j / cell) * nx + Math.floor(i / cell);
      const p = 4 * (j * w + i);
      const x = i + 0.5 - w / 2,
        y = h / 2 - j - 0.5;
      const garden = gardenAt(x, y);
      const marked = zones[p] > 100;
      const field = vegetation(pixels[4 * k], pixels[4 * k + 1], pixels[4 * k + 2]);
      const grass = garden ?? (marked ? zones[p + 1] > 110 : field && !(flags[k] & 4));
      data[p] = tints[3 * k];
      data[p + 1] = tints[3 * k + 1];
      data[p + 2] = tints[3 * k + 2];
      data[p + 3] = !roofTop[k] && grass ? 255 : 0;
    }
  return { data, width: w, height: h };
}
