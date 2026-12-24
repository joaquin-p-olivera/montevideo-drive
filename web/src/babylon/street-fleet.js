// Reuse the existing close-up bodies. Axles, plate identities, wheel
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
        const buffer = await read('./models/buceo/' + type + '-player.glb');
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
