import * as Geo from '../geometry/index.js';

// Normalised bands measured on the rectified Rivera pane. This public
// proxy uses only the shelf layout, not pixels from the private survey.
export function displayAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const c = canvas.getContext('2d');
  let seed = 724;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  c.fillStyle = '#152223';
  c.fillRect(0, 0, 1024, 512);
  const palette = ['#627e72', '#b2593e', '#8f996c', '#b3b79e', '#465c70', '#a89270', '#875139'];
  for (const y of [60, 115]) {
    c.fillStyle = '#ffe9af';
    c.fillRect(y === 60 ? 0 : 405, y, 1024, 4);
  }
  for (const [top, bottom] of [
    [137, 237],
    [291, 355],
    [364, 428],
    [436, 501],
  ]) {
    let tint;
    for (let i = 0; i < 48; i++) {
      if (!tint || random() < 0.23) tint = palette[Math.floor(random() * palette.length)];
      if (random() < 0.07) continue;
      const x = i * 21.5,
        h = (bottom - top) * (0.53 + 0.39 * random());
      c.fillStyle = tint;
      c.fillRect(x + 5, bottom - h, 8, 14);
      c.fillRect(x, bottom - h + 10, 18, h - 10);
      c.fillStyle = 'rgba(246,238,209,.38)';
      c.fillRect(x + 2, bottom - h * 0.62, 14, 12);
      c.fillRect(x + 2, bottom - h + 14, 2, h * 0.55);
      c.fillStyle = 'rgba(0,0,0,.35)';
      c.fillRect(x + 13, bottom - h + 10, 5, h - 10);
    }
    c.fillStyle = '#747164';
    c.fillRect(0, bottom, 1024, bottom === 237 ? 47 : 6);
  }
  return new Geo.Raster(canvas);
}

export function displayBays(openings) {
  return openings.map(({ position: [x, , z], height, display }) => {
    const s = -(x + 33.72234) * 0.59271852 + (-z - 116.12997) * 0.80540968;
    const t = (x + 33.72234) * 0.80540968 + (-z - 116.12997) * 0.59271852;
    return (
      !!display &&
      Math.abs(height - 2.3) < 0.01 &&
      ((Math.abs(s - 94) < 0.15 && t > -21 && t < -11) || (Math.abs(t + 11) < 0.15 && s > 85 && s < 94))
    );
  });
}
