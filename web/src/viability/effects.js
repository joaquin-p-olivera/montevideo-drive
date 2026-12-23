import * as Geo from '../geometry/index.js';

// Each street wall triangle with a horizontal bottom edge owns that edge.
// City data is east, north, elevation. Render coordinates are east, up, -north.
export function shopBays({ arrays: a, buildings }) {
  const p = a.wall_pos,
    bays = [];
  for (let i = 0; i < p.length; i += 9) {
    const id = a.wall_bld[i / 3],
      b = buildings[id];
    if (!b[11] || !a.wall_front[i / 3]) continue;
    for (let j = i; j < i + 9; j += 3) {
      const k = j === i + 6 ? i : j + 3;
      if (Math.abs(p[j + 2] - b[0]) > 0.05 || Math.abs(p[k + 2] - b[0]) > 0.05) continue;
      const dx = p[k] - p[j],
        dy = p[k + 1] - p[j + 1],
        length = Math.hypot(dx, dy);
      if (length < 1.3) continue;
      const count = Math.ceil(length / 3.4),
        height = Math.min(b[10], b[1]) - 0.75;
      if (height < 1) continue;
      for (let slot = 0; slot < count; slot++) {
        const t = (slot + 0.5) / count;
        bays.push({
          id,
          x: p[j] + t * dx,
          z: -p[j + 1] - t * dy,
          y: b[0] + 0.42 + height / 2,
          yaw: Math.atan2(dy, dx),
          width: length / count - 0.12,
          height,
        });
      }
    }
  }
  return bays;
}

// Shared shelf pattern with a lit strip at the top of the window.
function shelves() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const c = canvas.getContext('2d');
  c.fillStyle = '#172029';
  c.fillRect(0, 0, 128, 128);
  c.fillStyle = '#fff6cf';
  c.fillRect(8, 8, 112, 3);
  const colors = ['#8a5044', '#646756', '#957e4d', '#725349'];
  for (let j = 0; j < 3; ++j) {
    const y = 68 + j * 19;
    for (let i = 0; i < 14; ++i) {
      c.fillStyle = colors[(i + j) % colors.length];
      c.fillRect(2 + i * 9, y - 10, 7, 10);
    }
    c.fillStyle = '#9a8b6d';
    c.fillRect(0, y, 128, 2);
  }
  c.fillStyle = '#24262a';
  c.fillRect(62, 0, 4, 128);
  const map = new Geo.Raster(canvas);
  map.colorSpace = Geo.srgb;
  return map;
}

function displays(scene, bays) {
  const panes = new Geo.Batch(
    Geo.quad(),
    new Geo.Finish({
      map: shelves(),

      reflectivity: 0.42,
    }),
    bays.length
  );
  const frames = new Geo.Batch(
    Geo.box(),
    new Geo.Finish({ color: 0x2d353e, metalness: 0.32, roughness: 0.52 }),
    bays.length
  );
  panes.name = 'shop-glass';
  frames.name = 'shop-frames';
  const m = new Geo.Assembly();
  bays.forEach(({ x, y, z, width, height, yaw }, i) => {
    m.rotation.y = yaw;
    m.position.set(x, y, z);
    m.translateZ(0.07);
    m.scale.set(width, height, 0.12);
    m.updateMatrix();
    frames.setMatrixAt(i, m.matrix);
    m.translateZ(0.063);
    m.scale.set(width - 0.11, height - 0.11, 1);
    m.updateMatrix();
    panes.setMatrixAt(i, m.matrix);
  });
  scene.add(frames, panes);
}

// Match the same five linear-light taps in WebGL (GLSL) and WebGPU (TSL).

export async function effects({ scene, city, renderer }) {
  displays(scene, shopBays(city));
  renderer.effects();
}
