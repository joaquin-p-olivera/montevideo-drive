import * as Geo from './geometry/index.js';

// Synthetic Montevideo series for the simulator. No observed plates are copied.
const count = 128;
export function preparePlates(material) {
  if (material.map) return;
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'center';
  for (let i = 0; i < count; i++) {
    const x = (i % 8) * 256,
      y = Math.floor(i / 8) * 64;
    ctx.fillStyle = '#f7f8f4';
    ctx.fillRect(x, y, 256, 64);
    ctx.fillStyle = '#17478a';
    ctx.fillRect(x, y, 256, 14);
    ctx.fillStyle = 'white';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('URUGUAY', x + 128, y + 12);
    ctx.fillRect(x + 223, y + 2, 22, 11);
    ctx.fillStyle = '#418ac5';
    for (let j = 0; j < 4; j++) ctx.fillRect(x + 231, y + 3 + j * 2, 14, 1);
    ctx.fillStyle = '#12151a';
    ctx.font = 'bold 52px sans-serif';
    const serial = String(1000 + ((i * 4133 + 731) % 9000));
    ctx.fillText('SMD ' + serial, x + 128, y + 57, 226);
  }
  material.map = new Geo.Raster(canvas);
  material.map.colorSpace = Geo.srgb;
  material.map.anisotropy = 4;
}

export function contactShade() {
  const material = new Geo.Finish({
    color: 0x070708,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  return material;
}
