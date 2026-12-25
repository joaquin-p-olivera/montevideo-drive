// Use compact close-up shells. Axles, plate identities, wheel
// matrices and collision bounds always belong to the street model.
import { playerModel } from './vehicle-streams.js';
import { assetBytes } from './asset-streams.js';
import { triangles } from './surface-data.js';

export async function streetBodies(models, read = assetBytes) {
  // Wait for both requests before instancing anything. A failed download
  // must never mutate vehicle geometry after batches have been allocated.
  const results = await Promise.allSettled(
    ['suv', 'hatch'].map(async (type) => {
      const model = models[type];
      if (!model) return false;
      if (!model.detail) {
        const buffer = await read('./models/buceo/' + type + '-near.glb.gz', true);
        model.detail = playerModel(buffer, type, true);
      }
      model.districtLod = true;
      return true;
    })
  );
  return results.every((result) => result.status === 'fulfilled' && result.value);
}

// The box truck export is a solid white panel from behind. Model the
// split, rear frame, hinges, latches and reflectors in the trim batch.
export function cargoHardware() {
  const p = [],
    c = [],
    indices = [];
  function rect(x, y, z, w, h, col) {
    const first = p.length / 3;
    p.push(x, y, z, x, y + h, z, x, y + h, z + w, x, y, z + w);
    indices.push(first, first + 2, first + 1, first, first + 3, first + 2);
    for (let j = 0; j < 4; j++) c.push(...col);
  }
  const seal = [0.018, 0.022, 0.027],
    zinc = [0.34, 0.37, 0.39],
    red = [0.63, 0.018, 0.007];
  rect(-2.131, 0.74, -0.78, 1.56, 0.04, seal);
  rect(-2.131, 1.75, -0.78, 1.56, 0.038, seal);
  rect(-2.132, 0.76, -0.018, 0.036, 1.01, seal);
  for (const side of [-1, 1]) {
    rect(-2.131, 0.75, side * 0.76 - 0.019, 0.038, 1.03, seal);
    rect(-2.134, 0.8, side * 0.145 - 0.017, 0.034, 0.94, zinc);
    rect(-2.135, 1.05, side * 0.24 - 0.105, 0.21, 0.052, seal);
    for (const y of [0.87, 1.31, 1.63]) rect(-2.136, y, side * 0.712 - 0.074, 0.148, 0.051, zinc);
    rect(-2.137, 1.68, side * 0.54 - 0.14, 0.28, 0.047, red);
  }
  return triangles(p, indices, c);
}

// A shared centre per pad avoids collapsed triangles. Small tyre contacts
// only need eight perimeter samples, including the four rounded corners.
export function streetContact([a, b]) {
  const positions = [],
    normals = [],
    colors = [],
    indices = [];
  function vertex(x, z, alpha) {
    positions.push(x, 0.034, z);
    normals.push(0, 1, 0);
    colors.push(0.01, 0.01, 0.01, alpha);
  }
  const round = (x) => Math.sign(x) * Math.sqrt(Math.abs(x));
  function pad(x, z, length, width, opacity, steps) {
    const center = positions.length / 3;
    vertex(x, z, 0.84 * opacity);
    for (const scale of [0.74, 1]) {
      for (let i = 0; i < steps; i++) {
        const angle = (2 * Math.PI * i) / steps;
        const k = positions.length / 3;
        const next = i === steps - 1 ? k - i : k + 1;
        vertex(
          x + length * scale * round(Math.cos(angle)),
          z + width * scale * round(Math.sin(angle)),
          scale < 1 ? 0.68 * opacity : 0
        );
        if (scale < 1) indices.push(center, next, k);
        else indices.push(k - steps, next, k, k - steps, next - steps, next);
      }
    }
  }
  pad(0, 0, 2.43, 1.07, 1, 24);
  for (const x of [-a, a]) for (const z of [-b, b]) pad(x, z, 0.35, 0.255, 0.76, 8);
  return { positions, normals, colors, indices };
}
