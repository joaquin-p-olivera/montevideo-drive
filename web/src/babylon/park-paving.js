import survey from './park-walks.json' with { type: 'json' };
import { channel, triangles } from './surface-data.js';

// The IM terrain is lowered under streets on a two-metre grid. At
// sidewalk backs that recess can expose the buried part of the curb.
// Bridge it with a render-only strip, clipped to the park side offline.
// Start 2 cm below the slab, then meet the DTM over the next 2.2 m.
function parkShoulders(ground, add) {
  const { xy, indices, distance } = survey.shoulders;
  const vertices = [];
  for (let i = 0; i < distance.length; i++) {
    const x = xy[2 * i] * 0.01,
      y = xy[2 * i + 1] * 0.01;
    const t = Math.min(1, distance[i] / 220);
    const rise = 0.105 - 0.14 * t * t * (3 - 2 * t);
    vertices.push(x, ground.heightAt(x, y) + rise, -y);
  }
  add('ground', triangles(vertices, indices), undefined, undefined, null, 0, 1.85);
}

// Pink paving on the landward side of Pereyra. The IM orthophoto
// shows the walk starting at the roundabout and ending by the school.
// Keep the intersection and promenade on their own materials.
export function pereyraTiles(g) {
  const p = g.attributes.position;
  const colors = new Float32Array(p.count * 3).fill(1);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + 550,
      y = p.getZ(i) + 120;
    const station = y + 0.6 * (x - 360);
    if (x >= 343 && x < 439 && station > 264 && station < 284) colors.set([2.65, 1.42, 1.14], i * 3);
  }
  g.attributes.color = channel(colors, 3);
}

// The offline overlay is clipped against both published asphalt streams
// and the IM sidewalk export. Sample the post-repair terrain at runtime.
// Positions use the original east/north frame in integer centimetres.
export function parkPaving(ground, add) {
  const { xy, indices, rings } = survey;
  const pavement = [],
    color = [],
    curb = [],
    sides = [],
    uv = [];
  for (let i = 0; i < xy.length; i += 2) {
    const x = xy[i] * 0.01,
      y = xy[i + 1] * 0.01;
    pavement.push(x, ground.heightAt(x, y) + 0.125, -y);
    const pink = x > -217 && x < -102 && y < -110 && y > -201;
    if (pink) color.push(2.7, 1.67, 1.28);
    else color.push(1.55, 1.49, 1.4);
  }
  // Use the street material pipeline and the same tile buckets. Keep
  // these out of the coastal promenade / beach-access UV classification.
  add('sidewalk', triangles(pavement, indices, color), undefined, undefined, null, 0, 1.85);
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
  parkShoulders(ground, add);
  add('curb', triangles(curb, sides, null, uv));
}
