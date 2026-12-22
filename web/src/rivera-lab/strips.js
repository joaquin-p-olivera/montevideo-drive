// Shared dimensions of the measured Rivera storefront. Coordinates are local metres.
export function retailStrips(strip, { render, concrete, alloy, trim }) {
  // On the side the coordinate starts at the corner and runs toward Verdi.
  for (const side of [false, true]) {
    const face = (...args) => strip(side, ...args);
    const start = side ? 0 : 3.7,
      end = side ? 10 : 18;
    const bays = side
      ? [
          [0.55, 1.9],
          [2.45, 4.15],
          [4.7, 7.4],
          [7.95, 9.45],
        ]
      : [
          [6.7, 8],
          [8.55, 11.3],
          [11.85, 14.6],
          [15.15, 17.45],
        ];
    let left = side ? start : 6.15;
    for (const [a, b] of [...bays, [end, end]]) {
      if (a > left) face(render, (left + a) / 2, 1.66, 0.102, a - left - 0.009, 2.47, 0.018);
      if (a === end) break;
      face(alloy, (a + b) / 2, 0.426, 0.142, b - a, 0.038, 0.17);
      for (const x of [a + 0.021, b - 0.021]) face(trim, x, 1.64, 0.17, 0.044, 2.39, 0.061);
      face(trim, (a + b) / 2, 2.81, 0.173, b - a, 0.073, 0.064);
      left = b;
    }
    const from = side ? start : 6.15;
    for (let x = from; x < end; x += 1.2) {
      const w = Math.min(1.2, end - x);
      face(concrete, x + w / 2, 0.244, 0.105, w - 0.008, 0.34, 0.022);
    }
    // Flashing at the drip line, panel joints and the deep return in shadow.
    face(trim, (start + end) / 2, 2.852, 0.14, end - start, 0.078, 0.15);
    face(alloy, (start + end) / 2, 2.88, 0.727, end - start, 0.042, 0.043);
    for (let x = start + 0.86; x < end; x += 1.85) face(trim, x, 2.858, 0.41, 0.011, 0.013, 0.56);
    // Narrow folds within the surveyed parapet, leaving the existing ribs.
    for (let x = start + 0.25; x < end - 0.09; x += 0.28) face(alloy, x, 4.787, 0.157, 0.053, 2.04, 0.048);
  }
}
