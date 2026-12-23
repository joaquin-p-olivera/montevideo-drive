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

// The municipal sidewalk polygon includes the whole bank on the inland
// side of Pereyra. Clip its render triangles in local survey metres, so
// turf and pink paving meet at the same height even on the steep slope.
// Keep the paved paths above the bank and the school entrance intact.
export function pereyraTiles(g, add) {
  const p = g.attributes.position;
  const source = g.index.array;
  const city = [],
    turf = [],
    paving = [];
  // Clip one convex ring. The two complementary sides share crossings.
  function cut(ring, distance) {
    const inside = [],
      outside = [];
    let a = ring.at(-1);
    if (!a) return [inside, outside];
    for (const b of ring) {
      const da = distance(a),
        db = distance(b);
      if (da >= 0 !== db >= 0) {
        const cut = a.map((v, i) => v + (b[i] - v) * (da / (da - db)));
        inside.push(cut);
        outside.push(cut);
      }
      (db >= 0 ? inside : outside).push(b);
      a = b;
    }
    return [inside, outside];
  }
  function emit(ring, out) {
    for (let j = 2; j < ring.length; j++) {
      const a = ring[0],
        b = ring[j - 1],
        c = ring[j];
      if (Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) > 1e-7)
        out.push(...a, ...b, ...c);
    }
  }
  const station = ([x, , z]) => z + 120 + 0.6 * (x + 190);
  const bounds = [([x]) => x + 194, ([x]) => -121 - x, (v) => station(v) - 268, (v) => 284 - station(v)];
  for (let i = 0; i < source.length; i += 3) {
    const a = source[i],
      b = source[i + 1],
      c = source[i + 2];
    const x = p.getX(a),
      z = p.getZ(a);
    if (x < -206 || x > -110 || z < 94 || z > 178) {
      city.push(a, b, c);
      continue;
    }
    let ring = [a, b, c].map((j) => [p.getX(j), p.getY(j), p.getZ(j)]);
    if (bounds.some((test) => ring.every((v) => test(v) < 0))) {
      city.push(a, b, c);
      continue;
    }
    for (const test of bounds) {
      const [inside, outside] = cut(ring, test);
      emit(outside, paving);
      ring = inside;
    }
    const [bank, walk] = cut(ring, (v) => 276.4 + 0.041 * Math.max(0, -160 - v[0]) - station(v));
    emit(bank, turf);
    emit(walk, paving);
  }
  g.index = channel(Uint32Array.from(city), 1);
  if (turf.length) add('verge', triangles(turf), undefined, { r: 0.54, g: 0.75, b: 0.38 }, null, 0, 2.7);
  if (paving.length)
    add('sidewalk', triangles(paving), undefined, { r: 2.65, g: 1.42, b: 1.14 }, null, 0, 1.85);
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
