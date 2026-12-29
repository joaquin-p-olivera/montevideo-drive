import { services } from '../torino-drive.mjs';

// Fixed-pitch modules. Reserve the left field for the route and
// condense long names without changing the physical size of the diodes.
export function destination(ctx, index) {
  const [line, name] = services[index];
  const columns = 164;
  const left = line.length === 2 ? 32 : 44;
  const width = Math.min(12, (columns - left - 4) / name.length);
  const start = left + (columns - left - width * name.length) / 2;
  const legend = Array.from(name, (letter, i) => [
    letter,
    Math.round(start + i * width),
    6,
    2,
    2,
    Math.min(10, Math.floor(width) - 1),
  ]);
  matrix(ctx, 0, 0, 1024, 192, columns, 26, [[line, 4, 6, 2, 2], ...legend], true);
}
const glyphs = {
  ' ': [0, 0, 0, 0, 0, 0, 0],
  2: [14, 17, 1, 2, 4, 8, 31],
  6: [14, 16, 16, 30, 17, 17, 14],
  8: [14, 17, 17, 14, 17, 17, 14],
  B: [30, 17, 17, 30, 17, 17, 30],
  I: [14, 4, 4, 4, 4, 4, 14],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 17, 17, 17, 17, 14],
  1: [4, 12, 4, 4, 4, 4, 14],
  4: [2, 6, 10, 18, 31, 2, 2],
  5: [31, 16, 16, 30, 1, 1, 30],
  A: [14, 17, 17, 31, 17, 17, 17],
  C: [15, 16, 16, 16, 16, 16, 15],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  G: [15, 16, 16, 23, 17, 17, 15],
  N: [17, 25, 25, 21, 19, 19, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  '.': [0, 0, 0, 0, 0, 0, 4],
};
function matrix(ctx, x, y, w, h, columns, rows, lines, amber = false) {
  const dx = w / columns,
    dy = h / rows;
  const dots = new Uint8Array(columns * rows);
  for (const [word, left, top, sx, sy, span = 5 * sx] of lines) {
    for (let j = 0; j < word.length; j++) {
      const glyph = glyphs[word[j]];
      for (let i = 0; i < 7 * sy; i++)
        for (let k = 0; k < span; k++)
          if (glyph[Math.floor(i / sy)] & (16 >> Math.floor(((k + 0.5) * 5) / span)))
            dots[(top + i) * columns + left + j * 6 * sx + k] = 1;
    }
  }
  ctx.fillStyle = '#080b0f';
  ctx.fillRect(x, y, w, h);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const on = dots[j * columns + i];
      const cx = x + (i + 0.5) * dx,
        cy = y + (j + 0.5) * dy;
      if (on) {
        ctx.fillStyle = amber ? '#ce5908' : '#9c410a';
        ctx.fillRect(cx - 0.5 * dx, cy - 0.5 * dy, dx, dy);
      }
      ctx.beginPath();
      ctx.ellipse(cx, cy, 0.405 * dx, 0.405 * dy, 0, 0, 2 * Math.PI);
      ctx.fillStyle = on ? (amber ? '#ffc352' : '#ffae36') : '#13181d';
      ctx.fill();
    }
  const glare = ctx.createLinearGradient(x, y, x, y + h);
  glare.addColorStop(0, 'rgba(164,193,225,.19)');
  glare.addColorStop(0.56, 'rgba(140,168,199,.025)');
  glare.addColorStop(1, 'rgba(0,0,0,.14)');
  ctx.fillStyle = glare;
  ctx.fillRect(x, y, w, h);
}
// Original lettering and instrument graphics drawn at runtime. Coordinates
// are pixels in a single 2048 x 1024 sheet shared by all panels of a unit.
export function busAtlas(ctx, e) {
  const ink = '#122850',
    snow = '#f4f7f7',
    red = '#c12328';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  function label(x, y, w, h, fg, font, str, bg) {
    if (bg) {
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, w, h);
    }
    ctx.fillStyle = fg;
    ctx.font = font;
    ctx.fillText(str, x + w / 2, y + h * 0.53, w * 0.96);
  }
  function dot(x, y, r, col) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  function stroke(color, size, pts) {
    ctx.beginPath();
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.lineWidth = size;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  const number = e ? '711' : '027';
  if (e) {
    matrix(ctx, 0, 0, 1024, 192, 116, 22, [
      ['141', 3, 4, 2, 2],
      ['ADUANA', 43, 4, 2, 2],
    ]);
    // Paint the two arcs of the Cutcsa roundel separately.
    ctx.save();
    ctx.translate(90, 271);
    ctx.rotate(-0.25);
    ctx.beginPath();
    ctx.arc(0, 0, 72, Math.PI, 2 * Math.PI);
    ctx.fillStyle = '#4ab5e4';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 9, 69, 0.03, Math.PI);
    ctx.fillStyle = ink;
    ctx.fill();
    stroke('#e74729', 9, [
      [-69, 15],
      [-20, 4],
      [70, 4],
    ]);
    ctx.restore();
    label(173, 195, 510, 144, red, 'bold 126px sans-serif', 'CUTCSA');
  } else destination(ctx, 1);
  label(704, 192, 320, 160, ink, 'bold 132px sans-serif', number);
  matrix(ctx, 0, 352, 512, 160, 44, 18, [[e ? '141' : '60', 5, 2, 2, 2]]);
  label(
    512,
    352,
    512,
    160,
    e ? ink : '#ffdd56',
    'bold 101px monospace',
    'STP ' + number.padStart(4, '0'),
    e ? snow : '#15547a'
  );
  label(512, 352, 512, 34, 'white', 'bold 24px sans-serif', 'U R U G U A Y', ink);
  ctx.fillStyle = '#075594';
  ctx.fillRect(1024, 0, 192, 192);
  dot(1099, 29, 16, snow);
  dot(1101, 120, 48, snow);
  dot(1101, 120, 39, '#075594');
  stroke(snow, 12, [
    [1100, 49],
    [1109, 101],
    [1152, 101],
    [1177, 146],
    [1194, 139],
  ]);
  stroke(snow, 10, [
    [1105, 73],
    [1140, 73],
  ]);
  label(1216, 0, 320, 156, e ? '#d6d9da' : '#273447', 'bold 108px sans-serif', e ? 'BYD' : 'Marcopolo');
  label(1536, 0, 512, 148, ink, 'bold 106px sans-serif', '★ ★ ★ ★ ★');
  // Climate, charging and access symbols.
  for (let j = 0; j < 5; j++) {
    const x = 1592 + 99 * j;
    dot(x, 202, 44, ['#7bcfe4', ink, '#d4bf3c', '#526475', '#075594'][j]);
    label(x - 38, 164, 76, 76, snow, 'bold 55px sans-serif', ['❄', '↗', 'ϟ', 'i', '♿'][j]);
  }
  // Rear service cover. Keep the body paint visible between the stamped vents.
  ctx.save();
  ctx.translate(1024, 256);
  ctx.strokeStyle = '#18243193';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, 500, 224);
  const vent = ctx.createLinearGradient(0, 0, 0, 14);
  vent.addColorStop(0, '#111925');
  vent.addColorStop(0.6, '#454e57');
  vent.addColorStop(0.79, '#83909b');
  vent.addColorStop(1, '#ffffffbf');
  const columns = e ? 2 : 4;
  for (let row = 0; row < (e ? 6 : 5); row++) {
    ctx.save();
    ctx.translate(0, 17 + row * 17);
    ctx.fillStyle = vent;
    const pitch = (e ? 432 : 408 - row * 12) / columns;
    for (let col = 0; col < columns; col++)
      ctx.fillRect(256 + (col - columns / 2) * pitch + 4, 0, pitch - 8, 14);
    ctx.restore();
  }
  for (const x of [37, 475]) {
    dot(x, 173, 10, '#34424e');
    dot(x, 171, 7, '#a5afb4');
    dot(x, 172, 3, '#303539');
  }
  ctx.fillStyle = '#23334288';
  ctx.fillRect(157, 132, 198, 71);
  ctx.drawImage(ctx.canvas, 512, 352, 512, 160, 165, 139, 182, 57);
  ctx.restore();
  stroke(snow, 10, [
    [1564, 405],
    [1740, 405],
    [1756, 354],
    [1847, 354],
    [1847, 459],
    [1756, 459],
    [1740, 405],
  ]);
  for (const y of [382, 431])
    stroke(snow, 12, [
      [1847, y],
      [1918, y],
    ]);
  for (const [i, t] of [
    'PISO BAJO',
    'AIRE ACONDICIONADO',
    'RUMBO A LOS 100 AÑOS ...',
    '100% ELÉCTRICO',
  ].entries()) {
    label(512 * i + 22, 512, 470, 112, [red, red, ink, '#157384'][i], 'bold 74px sans-serif', t);
    ctx.fillStyle = i % 2 ? ink : red;
    ctx.fillRect(i * 512 + 4, 545, 16, 53);
  }
  // Dashboard and validator. Stationary preview, no live telemetry.
  ctx.fillStyle = '#08121c';
  ctx.fillRect(0, 640, 1024, 384);
  for (const x of [197, 827]) {
    dot(x, 831, 174, '#59788b');
    dot(x, 831, 169, '#101d28');
    for (let j = 0; j <= 40; j++) {
      const a = Math.PI * (0.78 + (1.44 * j) / 40),
        p = (r) => [x + r * Math.cos(a), 831 + r * Math.sin(a)];
      stroke(j > 35 ? red : '#abd5ee', j % 5 ? 2 : 5, [p(156), p(j % 5 ? 145 : 133)]);
      if (j % 5 === 0) {
        const [u, v] = p(109);
        label(u - 32, v - 16, 64, 32, snow, 'bold 28px sans-serif', String(x < 500 ? j * 3 : j * 2.5));
      }
    }
    stroke('#ef5543', 7, [
      [x, 831],
      [x - 101, 907],
    ]);
    dot(x, 831, 17, '#668098');
    label(x - 70, 879, 140, 51, snow, '25px sans-serif', x < 500 ? 'km/h' : e ? 'kW' : '×100 rpm');
  }
  label(387, 702, 250, 44, '#6fdaff', 'bold 33px monospace', e ? 'BYD' : 'TORINO');
  label(413, 766, 198, 114, snow, 'bold 88px monospace', '0');
  label(393, 893, 235, 40, '#5fe39e', 'bold 28px monospace', 'N    READY');
  label(1024, 640, 512, 384, snow, 'bold 69px sans-serif', 'STM', '#0a385d');
  label(1040, 866, 480, 91, snow, '40px sans-serif', 'Acerque su tarjeta', '#19669b');
  label(1536, 640, 512, 384, snow, 'bold 52px sans-serif', e ? '141   ADUANA' : '60   PZA INDEP.', '#122335');
  label(1554, 869, 476, 85, '#8fcce9', '35px monospace', 'SERVICIO  ' + number);
}

// Update the same atlas UVs for the imported and intermediate meshes.
// Only the intermediate mesh has a rear route number and dashboard screen.
export function serviceDisplay(material, intermediate = false) {
  let displayed = 1;
  return (index = 1) => {
    if (displayed === index) return;
    displayed = index;
    const map = material.albedoTexture,
      glow = material.emissiveTexture;
    const ctx = map.getContext(),
      mask = glow.getContext();
    destination(ctx, index);
    mask.drawImage(ctx.canvas, 0, 0, 1024, 192, 0, 0, 512, 96);
    if (intermediate) {
      const [line, name] = services[index];
      matrix(ctx, 0, 352, 512, 160, 44, 18, [[line, 5, 2, 2, 2]]);
      mask.drawImage(ctx.canvas, 0, 352, 512, 160, 0, 176, 256, 80);
      ctx.fillStyle = '#122335';
      ctx.fillRect(1536, 640, 512, 384);
      ctx.fillStyle = '#f4f7f7';
      ctx.textAlign = 'center';
      ctx.font = 'bold 48px sans-serif';
      ctx.fillText(line + ' ' + name, 1792, 844, 490);
      mask.drawImage(ctx.canvas, 1536, 640, 512, 384, 768, 320, 256, 192);
    }
    map.update(true);
    glow.update(true);
  };
}
