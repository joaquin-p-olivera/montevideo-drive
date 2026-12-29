// Offline only. Generate reviewed positional deltas and check the shipped inventory.
// Run from web/ with node tools/babylon/supports.mjs [--write].
import console from 'node:console';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { URL } from 'node:url';
import process from 'node:process';
import { streetSurvey } from './street-survey.mjs';
import { supportObstacles } from '../../src/rivera-lab/supports.js';
import { streetObstacles } from '../../src/rivera-lab/street-obstacles.js';
import { stopObstacles } from '../../src/rivera-lab/stop-obstacles.js';
import { plateLines } from '../../src/furniture.js';
import moves from '../../src/rivera-lab/support-moves.json' with { type: 'json' };
import park from '../../src/babylon/park-walks.json' with { type: 'json' };
import { roadSampler } from '../../src/wheel-contact.js';
const { ground, props, stands, palms, signals, signs } = await streetSurvey(false);
const { furniture, posts } = signs;
const groups = {
  tree: stands,
  palm: palms,
  lamp: props.lamps,
  signal: signals.items,
  post: posts,
  name: furniture.names,
  stop: furniture.stops,
  bus: props.stops,
};
const anchors = supportObstacles(props, stands, palms, signals.items, signs);
const walk = ground.sidewalkAt,
  road = ground.roadAt;
// The separate park pavement is 12.5 cm above repaired ground (park-paving.js).
const parkPos = [];
for (let i = 0; i < park.xy.length; i += 2) {
  const x = park.xy[i] * 0.01,
    y = park.xy[i + 1] * 0.01;
  parkPos.push(x, y, ground.heightAt(x, y) + 0.125);
}
const parkWalk = roadSampler({ road_pos: parkPos, road_idx: park.indices });
const stops = stopObstacles(props.stops);
const round = (n) => Number(n.toFixed(3));
const ring = Array.from({ length: 48 }, (_, i) => [
  Math.cos((i * Math.PI) / 24),
  Math.sin((i * Math.PI) / 24),
]);
function envelope(p) {
  const pts = [[0, 0]];
  const r = groups[p.model]?.[p.index];
  const radius = p.model === 'lamp' ? 0.196 : p.half;
  for (const [c, s] of ring) pts.push([c * radius, s * radius]);
  function line(a, len, offset) {
    for (let i = -24; i <= 24; i++)
      pts.push([
        ((len * i) / 24) * Math.cos(a) - offset * Math.sin(a),
        ((len * i) / 24) * Math.sin(a) + offset * Math.cos(a),
      ]);
  }
  if (p.model === 'name') {
    for (const [label, a] of [
      [r.a, r.ha],
      [r.b, r.hb],
    ])
      if (plateLines(label).length) for (const o of [-0.043, 0, 0.043]) line(a, 0.69, o);
  }
  if (p.model === 'post')
    line(
      r.travel + Math.PI / 2,
      r.panels.includes('yield') ? 0.42 : r.panels.includes('bumpRight') ? 0.39 : 0.335,
      0.046
    );
  if (p.model === 'stop') line(r.heading + Math.PI / 2, 0.33, 0.05);
  if (p.model === 'bus') {
    for (const b of stops.filter((b) => b.index === p.index)) {
      const c = Math.cos(b.heading),
        s = Math.sin(b.heading);
      for (const u of [-b.half, 0, b.half])
        for (const v of [-b.width, 0, b.width])
          pts.push([b.x - p.x + c * u - s * v, b.y - p.y + s * u + c * v]);
      if (b.part === 'sign')
        for (const [u, v] of ring) pts.push([b.x - p.x + 0.32 * u, b.y - p.y + 0.32 * v]);
    }
  }
  return pts;
}
for (const [index, [x, y]] of props.stops.entries()) anchors.push({ model: 'bus', index, x, y, half: 0.08 });
const hits = (x, y, pts) => pts.some(([u, v]) => road(x + u, y + v) != null);
const bad = anchors.filter((p) => hits(p.x, p.y, envelope(p)));
const fixed = streetObstacles(props).filter((p) => !p.part);
const id = (p) => p.model + '-' + p.index;
const other = [...anchors, ...fixed];
const changes = [];
const plan = new Map();
function find(p) {
  const { model: m, index: i } = p;
  const pts = envelope(p);
  const neighbors = other.filter((q) => q !== p && Math.hypot(q.x - p.x, q.y - p.y) < 22);
  const planted = m === 'tree' || m === 'palm';
  let best;
  const source = groups[m][i],
    oldZ = source.z ?? source[2];
  for (let step = 1; step <= 68; step++) {
    const d = step * 0.2;
    if (best && d > best.score) break;
    for (const [c, s] of ring) {
      const x = round(p.x + d * c),
        y = round(p.y + d * s);
      if (!ground.inside(x, y) || road(x, y) != null || ground.roofAt(x, y) > 0) continue;
      const onWalk = walk(x, y);
      const z = round(onWalk ?? ground.heightAt(x, y));
      if (z < 0.2 || Math.abs(z - oldZ) > 1.5 + d * 0.15) continue;
      let score = d + (onWalk == null ? 3 : 0) + Math.abs(z - oldZ) * 0.5;
      if (best && score >= best.score) continue;
      if (m === 'bus' && Math.abs(c * Math.sin(source[3]) - s * Math.cos(source[3])) > 0.15) continue;
      const pad = (m === 'bus' ? 0.3 : planted ? 0.29 : 0.19) + p.half;
      if (
        ring.some(
          ([u, v]) => road(x + pad * u, y + pad * v) != null || ground.roofAt(x + pad * u, y + pad * v) > 0
        )
      )
        continue;
      if (hits(x, y, pts) || pts.some(([u, v]) => ground.roofAt(x + u, y + v) > 0)) continue;
      let blocked = false;
      for (const q of neighbors) {
        const a = plan.get(q) ?? q;
        const gap = Math.hypot(x - a.x, y - a.y);
        const limit =
          q.model === 'bus' || m === 'bus'
            ? 3
            : q.model === m && m === 'tree'
              ? 3.2
              : Math.max(0.88, p.half + (q.radius ?? q.half) + 0.55);
        if (gap < limit) {
          blocked = true;
          break;
        }
        if (m === 'tree' && q.model === 'tree' && gap < 6) score += 6 - gap;
      }
      if (blocked) continue;
      if (onWalk != null && ring.some(([u, v]) => walk(x + u * p.half, y + v * p.half) == null)) score += 0.5;
      if (!best || score < best.score)
        best = { x, y, z, score, surface: onWalk == null ? 'verge' : 'sidewalk' };
    }
  }
  return best;
}
for (const p of bad.sort((a, b) => Number(b.model === 'bus') - Number(a.model === 'bus'))) {
  const a = find(p);
  assert.ok(a, 'No safe placement for ' + id(p));
  // Avoid snapping trees from adjacent verges into the middle of a park path.
  if (a.surface === 'verge' && parkWalk(a.x, a.y) != null) {
    a.z = round(parkWalk(a.x, a.y));
    a.surface = 'park';
  }
  plan.set(p, a);
  const d = round(Math.hypot(p.x - a.x, p.y - a.y));
  changes.push({
    id: id(p),
    model: p.model,
    from: [p.x, p.y],
    to: [a.x, a.y, a.z],
    d,
    surface: a.surface,
    reason: road(p.x, p.y) != null ? 'center' : 'edge',
  });
}

function nearestStreet(x, y) {
  let best = Infinity,
    name = '';
  for (const route of props.network) {
    if (!route.name) continue;
    for (let i = 1; i < route.pts.length; i++) {
      const [u, v] = route.pts[i - 1],
        dx = route.pts[i][0] - u,
        dy = route.pts[i][1] - v;
      const t = Math.min(1, Math.max(0, ((x - u) * dx + (y - v) * dy) / (dx * dx + dy * dy || 1)));
      const distance = Math.hypot(x - u - dx * t, y - v - dy * t);
      if (distance < best) {
        best = distance;
        name = route.name;
      }
    }
  }
  return best < 25 ? name : '';
}
const output = changes.map(({ model, from, to }) => [model, ...from, ...to]);
if (process.argv.includes('--write')) {
  const csv = ['id,nearest_street,reason,from_east,from_north,to_east,to_north,to_height,metres,surface'];
  for (const row of changes) {
    const street = nearestStreet(...row.from);
    csv.push(
      [row.id, JSON.stringify(street), row.reason, ...row.from, ...row.to, row.d, row.surface].join(',')
    );
  }
  await writeFile(
    new URL('../../../docs/art/technical/rivera/integration/supports/sites.csv', import.meta.url),
    csv.join('\n') + '\n'
  );
  await writeFile(
    new URL('../../src/rivera-lab/support-moves.json', import.meta.url),
    '[\n' + output.map((row) => '  ' + JSON.stringify(row).replaceAll(',', ', ')).join(',\n') + '\n]\n'
  );
} else {
  assert.deepEqual(output, moves, 'Survey changed. Review the placement diff before accepting it.');
}
console.log('Checked', anchors.length, 'anchors. Corrections', changes.length);

// Optional north-up diagnostic rasters for the review atlas. Pixel classes
// come from the same street and park surfaces as the eligibility tests.
const maps = process.argv.indexOf('--maps');
if (maps >= 0) {
  const rows = [];
  for (const row of changes) {
    const [u, v] = row.from,
      [x, y] = row.to;
    const size = Math.max(6, row.d + 4),
      scale = 128 / size;
    const pixels = [];
    for (let j = 0; j < 128; j++)
      for (let i = 0; i < 128; i++) {
        const east = (u + x) / 2 + (i - 63.5) / scale,
          north = (v + y) / 2 - (j - 63.5) / scale;
        pixels.push(
          road(east, north) != null
            ? 'r'
            : walk(east, north) != null || parkWalk(east, north) != null
              ? 'w'
              : ground.roofAt(east, north) > 0
                ? 'b'
                : 'g'
        );
      }
    rows.push({
      id: row.id,
      dx: ((x - u) * scale) / 2,
      dy: ((v - y) * scale) / 2,
      d: row.d,
      pixels: pixels.join(''),
    });
  }
  await writeFile(process.argv[maps + 1], JSON.stringify(rows));
}
