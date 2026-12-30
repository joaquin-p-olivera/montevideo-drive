// Coordinates are metres from the Grido end of the surveyed shop. The
// return continues around the corner on Solano. All fittings stay within
// the existing canopy projection. The printed offers are fictional.
export function shopFittings(part, poster) {
  // Grido's fixed blue canopy: weathered folded lip, recessed fascia seam
  // and two cool downlights under the existing projection.
  part(false, 'trim', 0x102b60, 1.79, 2.912, 0.778, 3.62, 0.052, 0.061);
  part(false, 'flashing', 0x77879d, 1.79, 3.694, 0.757, 3.62, 0.035, 0.101);
  for (const x of [0.78, 2.82]) {
    part(false, 'trim', 0x252b35, x, 2.888, 0.48, 0.3, 0.04, 0.18);
    part(false, 'strip', 0xd9f1fc, x, 2.86, 0.48, 0.247, 0.018, 0.142);
  }
  for (const side of [false, true]) {
    const start = side ? -0.7 : 3.64;
    const end = side ? 10 : 18.7;
    const mid = (start + end) / 2;
    const length = end - start;
    const ledge = (kind, color, height, offset, h, d) =>
      part(side, kind, color, mid, height, offset, length, h, d);

    // A folded return catches sunlight above the fascia. Underneath it,
    // the recessed seam and drip rail break the silhouette in grazing views.
    ledge('trim', 0x232524, 3.767, 0.652, 0.056, 0.268);
    ledge('flashing', 0xb4b5b0, 3.81, 0.754, 0.037, 0.108);
    ledge('trim', 0x262628, 2.902, 0.751, 0.043, 0.069);
    ledge('flashing', 0xb6b5a9, 2.871, 0.754, 0.022, 0.067);
    // Short tarnished sections below panel joints, inside the drip line.
    for (const [x, len] of side
      ? [
          [1.1, 0.25],
          [3.76, 0.51],
          [7.52, 0.16],
        ]
      : [
          [4.93, 0.29],
          [8.35, 0.15],
          [11.79, 0.39],
          [16.45, 0.23],
        ]) {
      part(side, 'trim', 0x645d51, x, 2.874, 0.79, len, 0.019, 0.013);
      part(side, 'trim', 0x928773, x + len * 0.31, 2.862, 0.791, len * 0.29, 0.012, 0.012);
    }
    for (let x = start + 0.07; x < end; x += 1.24) {
      part(side, 'trim', 0x444444, x, 4.812, 0.228, 0.05, 2.04, 0.034);
      for (const y of [3.92, 5.68]) part(side, 'flashing', 0xa0a49e, x, y, 0.251, 0.028, 0.032, 0.019);
    }
    // Glazed tile courses and projecting stone bases on the masonry piers.
    for (const x of side ? [0.275, 2.175, 4.425, 7.675, 9.725] : [6.425, 8.275, 11.575, 14.875, 17.725]) {
      part(side, 'trim', 0x48443e, x, 1.63, 0.118, 0.523, 2.408, 0.032);
      for (let j = 0; j < 8; j++) {
        const shade = [0xd5c9b3, 0xd9cdb9, 0xc9bfae, 0xd4c8b9][(Math.round(x * 5) + j) % 4];
        part(side, 'trim', j === 7 ? 0xa79d90 : shade, x, 0.578 + j * 0.3, 0.153, 0.515, 0.296, 0.064);
      }
      part(side, 'plinth', 0xafa79b, x, 0.247, 0.177, 0.538, 0.35, 0.18);
      part(side, 'flashing', 0xa69c8f, x, 0.425, 0.196, 0.538, 0.023, 0.153);
    }
  }

  // Narrow extruded price rails at the coolers, separated from the glass.
  for (const [x, w] of [
    [9.925, 2.75],
    [13.225, 2.75],
    [16.3, 2.3],
  ]) {
    for (const y of [0.94, 1.57, 2.19]) {
      part(false, 'shelf', 0x38332f, x, y, -0.053, w - 0.22, 0.043, 0.06);
      for (let i = 0; i < 6; i++)
        part(
          false,
          'shelf',
          i % 3 === 0 ? 0xf1bc4b : 0xf0e1bc,
          x + (w * (i - 2.5)) / 7,
          y,
          -0.019,
          0.108,
          0.032,
          0.008
        );
    }
  }
  // Keep the documented centre display and door glass clear.
  poster(0, 9.19, 1.86, 0.196, 0.71, 1.02);
  poster(1, 15.67, 1.69, 0.196, 0.54, 0.78);
  poster(2, 7.35, 1.07, 0.212, 0.8, 0.47);
  poster(3, 2.82, 1.47, 0.219, 0.63, 0.91);
}

export function shopPrint() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  for (const [i, [paper, accent, headline, offer, footer]] of [
    ['#f6d154', '#bc2e23', 'OFERTA', '2×1', 'FIN DE SEMANA'],
    ['#a71d26', '#ffdd85', 'AHORRÁ', '25%', 'EN BEBIDAS'],
    ['#212c31', '#eae5cf', 'ACEPTAMOS', 'PAGOS', 'CON TARJETA'],
    ['#185b89', '#ffe3a1', 'HELADOS', '2×1', 'LOS MARTES'],
  ].entries()) {
    ctx.save();
    ctx.translate((i % 2) * 512, Math.floor(i / 2) * 512);
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 5;
    ctx.strokeRect(21, 22, 470, 468);
    ctx.fillStyle = accent;
    ctx.fillRect(33, 35, 446, 103);
    ctx.textAlign = 'center';
    ctx.fillStyle = paper;
    ctx.font = '900 78px sans-serif';
    ctx.fillText(headline, 256, 114, 416);
    ctx.fillStyle = accent;
    ctx.font = '900 227px sans-serif';
    ctx.fillText(offer, 256, 348, 425);
    ctx.font = 'bold 48px sans-serif';
    ctx.fillText(footer, 256, 424, 410);
    ctx.restore();
  }
  return canvas;
}
