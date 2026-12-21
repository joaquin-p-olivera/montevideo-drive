import { BufferGeometry, BufferAttribute, Color, PlaneGeometry, SRGBColorSpace } from 'three';

// Distant silhouettes use the actual wall survey, including setbacks. Keep
// towers and broad mid-rise facades beyond the street envelope. No remote roof downloads,
// fabricated towers, windows or additional collision bodies.
export function distantCity(city, ground, add) {
  const { wall_pos: p, wall_bld: ids } = city.arrays;
  const position = [],
    colors = [],
    tint = new Color();
  for (let i = 0; i < ids.length; i += 3) {
    const b = city.buildings[ids[i]];
    if (b[1] < 7) continue;
    // Skip small roof steps that have less than a pixel of area at range.
    const a = i * 3;
    const ux = p[a + 3] - p[a],
      uy = p[a + 4] - p[a + 1],
      uz = p[a + 5] - p[a + 2];
    const vx = p[a + 6] - p[a],
      vy = p[a + 7] - p[a + 1],
      vz = p[a + 8] - p[a + 2];
    if (
      (uy * vz - uz * vy) ** 2 + (uz * vx - ux * vz) ** 2 + (ux * vy - uy * vx) ** 2 <
      (b[1] < 12 ? 4 * 18 ** 2 : 0.04)
    )
      continue;
    tint.setRGB(b[6], b[7], b[8], SRGBColorSpace);
    for (let j = 3 * i; j < 3 * i + 9; j += 3) {
      const z = p[j + 2];
      position.push(p[j], z <= b[0] + 0.05 ? b[0] - 2 : z, -p[j + 1]);
      colors.push(tint.r, tint.g, tint.b);
    }
  }
  if (position.length) {
    const shell = new BufferGeometry();
    shell.setAttribute('position', new BufferAttribute(Float32Array.from(position), 3));
    shell.setAttribute('color', new BufferAttribute(Float32Array.from(colors), 3));
    shell.computeVertexNormals();
    add('distant-city', shell);
  }

  // Lower the coarse surface below the near DTM to hide the change in pitch.
  const { w, h } = ground;
  const land = new PlaneGeometry(w, h, Math.ceil(w / 10), Math.ceil(h / 10)).rotateX(-Math.PI / 2);
  const vertices = land.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    vertices.setY(i, ground.heightAt(vertices.getX(i), -vertices.getZ(i)) - 0.95);
  }
  land.computeVertexNormals();
  add('distant-land', land);
  add('open-water', new PlaneGeometry(w + 1700, h + 1700).rotateX(-Math.PI / 2).translate(0, -0.38, 0));
}

export const distant = (kind) => kind === 'distant-city' || kind === 'distant-land' || kind === 'open-water';
