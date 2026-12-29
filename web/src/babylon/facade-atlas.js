// Each cell uses a 512 x 512 grid. The generated grocery fallback in
// cell 2 is replaced only for the surveyed Rivera display.
import { towerBands } from './fronts.js';

function sheet(size, draw) {
  const image = document.createElement('canvas');
  image.width = size * 4;
  image.height = size * 2;
  const c = image.getContext('2d');
  const box = (fill, x, y, w, h) => {
    c.fillStyle = fill;
    c.fillRect(x, y, w, h);
  };
  function fade(x, y, w, h, start, end, across = false) {
    const g = c.createLinearGradient(x, y, across ? x + w : x, across ? y : y + h);
    g.addColorStop(0, start);
    g.addColorStop(1, end);
    box(g, x, y, w, h);
  }
  let seed = 2523;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 8; i++) {
    c.save();
    c.translate((i % 4) * size, (i >> 2) * size);
    c.scale(size / 512, size / 512);
    c.beginPath();
    c.rect(0, 0, 512, 512);
    c.clip();
    draw(i, { box, fade, random, c });
    c.restore();
  }
  return image;
}

// Half-texel padding alone is insufficient at street-level grazing angles.
// Use the central 97% of a cell to limit bleed at lower mip levels.
export function cellUV(cell, u, v) {
  return [((cell % 4) + 0.015 + 0.97 * u) / 4, (1 - (cell >> 2) + 0.015 + 0.97 * v) / 2];
}

export function residenceSheet(furnished = false, lit = false) {
  return sheet(256, (i, { box, fade, random }) => {
    fade(0, 0, 512, 512, '#597083', '#202a33');
    box('#17232b', 298, 122, 176, 260);
    box('#111a23', 305, 130, 159, 228);
    fade(0, 372, 512, 140, '#4e5254', '#272729');
    if (furnished) {
      const warm = [0, 4, 5, 7].includes(i);
      fade(0, 0, 512, 376, warm ? '#a5876a' : '#576475', warm ? '#544639' : '#242d35');
      const x = i % 2 ? 280 : 100;
      box('#302929', x, 127, 125, 98);
      box('#b1a388', x + 6, 133, 113, 86);
      fade(x + 15, 142, 95, 68, '#667786', '#343f48');
      box('#2a2626', 88, 321, 344, 80);
      for (let k = 0; k < 11; k++)
        box(['#615649', '#896754', '#343d49'][k % 3], 93 + k * 10, 279 + (k % 3) * 5, 8, 42 - (k % 3) * 5);
      box('#725847', 84, 316, 350, 7);
      if (lit && !warm) box('#061223ca', 0, 0, 512, 512);
    }
    const width = [75, 148, 0, 241, 195, 0, 99, 90][i];
    for (const side of [0, 1])
      for (let x = 0; x < width; x += 21) {
        const at = side ? 512 - x - 20 : x;
        const color = i % 3 === 0 ? '#b8b2a7' : '#969b9d';
        fade(at, 0, 22, 469, '#4a5158', color, true);
        box('#0e17273c', at, 451, 22, 11);
      }
    const drop = [26, 90, 402, 0, 10, 130, 0, 46][i];
    for (let y = 0; y < drop; y += 11) {
      box('#938f87', 0, y, 512, 11);
      box('#b8b7af', 0, y + 1, 512, 2);
      box('#5f5e59', 0, y + 9, 512, 2);
    }
    fade(0, drop, 512, 38, '#0e0d0ce5', '#17141100');
    fade(0, 0, 512, 467, '#00040891', '#07112316');
    // Seal shadows and a secondary reflection sit inside the mullions.
    fade(0, 0, 512, 92, '#08121cc9', '#11192300');
    for (const x of [18, 260]) {
      fade(x, 0, 32, 512, '#030a1782', '#18212e00', true);
      fade(x, 462, 235, 37, '#08111700', '#07101e99');
    }
    for (const x of [1, 245, 493]) {
      box('#282d31', x, 0, 19, 512);
      box('#8b928c', x + 1, 0, 3, 512);
      box('#080b1140', x + 18, 0, random() * 7 + 4, 512);
    }
    if (lit) box([0, 4, 5, 7].includes(i) ? '#dd843419' : '#000000b9', 0, 0, 512, 512);
    for (const y of [0, 495]) box('#252930', 0, y, 512, 19);
  });
}

function shelf({ box, fade, random }, top, bottom, pharmacy) {
  const colors = pharmacy
    ? ['#c9c9c8', '#7b99bd', '#e2d6b8', '#7a8c87', '#ad686e', '#dad9d8']
    : ['#56765f', '#b45840', '#987549', '#e7d6b2', '#2c483a', '#455865', '#946167', '#283434'];
  const count = pharmacy ? 26 : 31;
  let color;
  for (let i = 0; i < count; i++) {
    if (!color || random() < 0.24) color = colors[Math.floor(random() * colors.length)];
    if (random() < 0.085) continue;
    const x = (i * 512) / count,
      w = 512 / count - 1,
      h = (bottom - top) * (0.65 + 0.33 * random());
    const neck = pharmacy ? 0 : h * 0.2;
    box(color, x, bottom - h + neck, w, h - neck);
    if (neck) {
      box(color, x + w * 0.27, bottom - h, w * 0.46, neck);
      box('#bbad91', x + w * 0.22, bottom - h, w * 0.56, 3);
    }
    box('#e9ebd288', x, bottom - h * 0.58, w, h * 0.28);
    box('#21233494', x + 2, bottom - h * 0.5, w - 4, 2);
    fade(x, bottom - h + neck, w, h - neck, '#fffdcc30', '#02060d9e', true);
  }
  fade(0, bottom - 14, 512, 14, '#00000000', '#000716b5');
  box('#959081', 0, bottom, 512, 5);
  box('#343638', 0, bottom + 5, 512, 4);
  for (let i = 0; i < 8; i++) box('#efe6c0', (512 / 8) * i + 7, bottom, 13, 4);
}

export function displayImage() {
  const image = new Image();
  image.src = './textures/rivera/display.png';
  return image;
}

// The two strips and four exposed shelf levels follow the normalised
// heights measured from Mapillary 1632134304603562 (March 2026).
export async function installDisplay(groups, study = false, volume = false, image) {
  const atlas = groups.find((g) => g.kind === 'shop-recess')?.map;
  if (!atlas) return;
  image ??= displayImage();
  // Keep the original shelf drawing on older cached deployments.
  try {
    await image.decode();
  } catch {
    return;
  }
  const c = atlas.getContext('2d');
  c.save();
  c.filter = 'brightness(1.33)';
  if (study) {
    // The two adjacent displays are proxies. Vary the crop and keep the
    // surveyed centre panel intact. Share the existing texture and mip chain.
    for (const i of [0, 1]) {
      const x = i * 512;
      c.filter = i ? 'brightness(1.63) saturate(1.18)' : 'brightness(1.54)';
      c.drawImage(image, i ? 88 : 0, 0, 296, 320, x, 0, 512, 512);
      c.filter = 'none';
      const shade = c.createLinearGradient(x, 0, x + 512, 0);
      shade.addColorStop(0, '#0a101bd4');
      shade.addColorStop(0.14, '#0a101b00');
      shade.addColorStop(0.84, '#0a101b00');
      shade.addColorStop(1, '#0a101bd4');
      c.fillStyle = shade;
      c.fillRect(x, 0, 512, 512);
    }
    c.filter = 'brightness(1.6)';
  }
  c.drawImage(image, 1024, 0, 512, 512);
  if (volume) {
    const corner = new Image();
    corner.src = './textures/rivera/corner.jpg';
    try {
      await corner.decode();
      c.filter = 'brightness(1.52)';
      c.drawImage(corner, 0, 0, 512, 250);
    } catch {
      // Old deployments keep the previous proxy.
    }
    c.filter = 'none';
    // Bake room falloff and shelf contact into existing mipmaps.
    for (let i = 0; i < 8; i++) {
      if (i === 5) continue;
      const x = (i % 4) * 512,
        y = (i >> 2) * 512;
      const falloff = c.createRadialGradient(x + 260, y + 190, 52, x + 260, y + 190, 370);
      falloff.addColorStop(0, '#ffd69414');
      falloff.addColorStop(0.53, '#4b321411');
      falloff.addColorStop(1, '#141115c0');
      c.fillStyle = falloff;
      c.fillRect(x, y, 512, 512);
      if (i > 2) continue;
      for (const height of [250, 342, 405, 467]) {
        const band = c.createLinearGradient(0, y + height - 14, 0, y + height + 13);
        band.addColorStop(0, '#140f1000');
        band.addColorStop(0.48, '#170d0dba');
        band.addColorStop(0.53, '#f8d79b80');
        band.addColorStop(1, '#ffc57000');
        c.fillStyle = band;
        c.fillRect(x, y + height - 14, 512, 27);
      }
    }
  }
  c.restore();
}

export function shopSheet() {
  return sheet(512, (i, tools) => {
    const { box, fade } = tools;
    fade(0, 0, 512, 512, '#182323', '#605b4f');
    fade(0, 0, 512, 162, '#484945', '#21282b');
    for (const y of [60, 115]) {
      const x = i === 3 ? 50 : y === 60 ? 0 : 201;
      box('#fff4cd', x, y, 512 - x, 5);
      fade(x, y + 5, 512 - x, 18, '#ffe58f55', '#ffffee00');
    }
    if (i < 3) {
      for (const [top, bottom] of [
        [139, 237],
        [291, 355],
        [364, 428],
        [436, 501],
      ])
        shelf(tools, top, bottom, false);
      box('#8e8d7b', 0, 244, 512, 37);
      box('#4d4a3b', 0, 281, 512, 4);
    } else if (i === 6) {
      for (let y = 205; y < 450; y += 58) shelf(tools, y, y + 45, true);
      box('#353736', 0, 441, 512, 29);
    } else if (i === 7) {
      fade(0, 0, 512, 512, '#7d8b90', '#bbc4c5');
      box('#c4cdcf', 0, 149, 512, 320);
    } else {
      // Glazed entrances. Suggest a distant wall, the floor and the light
      // well without asserting a particular floorplan behind the doors.
      box('#746f62', 0, 167, 512, 225);
      box('#232e31', 160, 178, 193, 213);
      box('#303c3f', 177, 193, 164, 193);
      box('#45494a', 0, 376, 512, 18);
      fade(0, 394, 512, 118, '#a09b84', '#625f54');
      box('#dccda540', 144, 406, 196, 14);
      if (i === 4) {
        box('#918c82', 2, 271, 155, 107);
        box('#d1d7cd', 2, 271, 155, 14);
        box('#6883a4', 2, 305, 155, 8);
      }
      if (i === 5) fade(0, 0, 512, 512, '#314451', '#707979');
    }
    // Recessed shelf rails cast downwards. Keep the frost film and
    // entrances independent of the merchandise layout.
    if (i < 3 || i === 6) {
      const levels = i === 6 ? [250, 308, 366, 424, 482] : [237, 355, 428, 501];
      for (const bottom of levels) {
        fade(0, bottom + 7, 512, 19, '#080914bd', '#0b111500');
        box('#efe8cf97', 0, bottom, 512, 2);
      }
    }
    fade(0, 0, 512, 512, '#00041237', '#01070b32');
    fade(0, 0, 61, 512, '#06101bc8', '#06101b00', true);
    fade(454, 0, 58, 512, '#04091a00', '#050913bc', true);
    fade(0, 0, 512, 130, '#0a0e16d9', '#00030a00');
  });
}

export function towerSheet() {
  const base = towerBands();
  return sheet(256, (i, { c, box, fade, random }) => {
    c.drawImage(base, 0, 0, 512, 512);
    for (let pane = 0; pane < 4; pane++) {
      const x = pane * 128 + 4;
      const width = 106 * random();
      fade(x, 99, width, 243, '#6e7a7808', '#b4b1a679', true);
      box('#232528', x, 99, 5, 246);
      box('#a4b0aa', x, 346, 121, 4);
      fade(x, 346, 120, 121, '#44586d1c', '#283a4863');
    }
    fade(0, 83, 512, 188, '#070b10cb', '#070d1200');
    box('#cfcfc6', 0, 9, 512, 7);
    box('#575451', 0, 72, 512, 8);
    for (const x of [0, 494]) fade(x, 95, 18, 416, '#716c65', '#bebbb0', true);
  });
}

// Simulated occupancy for the existing glass bands. The albedo repeats
// every 16 panes and two storeys. Extend emission over 32 of each to keep
// dark gaps between apartments, without adding lights or geometry.
export function towerLights() {
  const mask = document.createElement('canvas');
  mask.width = 256;
  mask.height = 512;
  const ctx = mask.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 256, 512);
  let seed = 71423;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const shades = ['#ffddac', '#dfd8c4', '#b49a7a', '#c5d0d4', '#a99373'];
  for (let floor = 0; floor < 32; floor++) {
    for (let pair = 0; pair < 16; pair++) {
      if (random() > 0.25) continue;
      const first = random() < 0.5 ? 0 : 1;
      const color = shades[Math.floor(random() * shades.length)];
      for (let j = 0; j < 2; j++) {
        if (j !== first && random() < 0.48) continue;
        const x = 16 * pair + 8 * j,
          y = 16 * floor;
        // The fascia, columns and parapet must remain unlit.
        ctx.fillStyle = color;
        ctx.fillRect(x + 1, y + 4, 6, 6);
        ctx.fillStyle = '#352c25';
        ctx.fillRect(x + 1, y + 10, 6, 1);
      }
    }
  }
  return mask;
}
