import survey from './park-walks.json' with { type: 'json' };
import { triangles } from './surface-data.js';

// The offline overlay is clipped against both published asphalt streams
// and the IM sidewalk export. Sample the post-repair terrain at runtime.
// Positions use the original east/north frame in integer centimetres.
export function parkPaving(ground, add) {
  const { xy, indices, rings } = survey;
  const pavement = [],
    curb = [],
    sides = [],
    uv = [];
  for (let i = 0; i < xy.length; i += 2) {
    const x = xy[i] * 0.01,
      y = xy[i + 1] * 0.01;
    pavement.push(x, ground.heightAt(x, y) + 0.15, -y);
  }
  // Use the street material pipeline and the same tile buckets. Keep
  // these out of the coastal promenade / beach-access UV classification.
  add('sidewalk', triangles(pavement, indices), undefined, { r: 1.06, g: 0.88, b: 0.77 }, null, 0, 1.85);
  for (const ring of rings) {
    let station = 0;
    let prev = ring.at(-1) * 3;
    for (const i of ring) {
      const next = i * 3,
        start = curb.length / 3;
      const length = Math.hypot(pavement[next] - pavement[prev], pavement[next + 2] - pavement[prev + 2]);
      const end = station + length;
      // Extend below the 45 cm terrain recess around the draped roads.
      // Only the short face above the existing street surface is visible.
      for (const j of [prev, next]) {
        const x = pavement[j],
          top = pavement[j + 1],
          z = pavement[j + 2];
        curb.push(x, top, z, x, top - 0.65, z);
        const u = (j === prev ? station : end) / 1.8;
        uv.push(u, 1 / 12, u, -0.5 / 1.8);
      }
      sides.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
      prev = next;
      station = end;
    }
  }
  add('curb', triangles(curb, sides, null, uv));
}
