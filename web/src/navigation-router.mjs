import { streetRules, allowsTravel } from './street-rules.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const point = ([x, y]) => ({ x, y });
const lerp = (a, b, t) => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
function project(p, { a, b, length }) {
  const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (length * length);
  return Math.max(0, Math.min(1, t));
}

// Test connectors as well as the exported paths. A gap in the sidewalk
// inventory must never become a shortcut across a building or the sea.
function passage(ground, a, b, walk) {
  if (!ground) return true;
  const n = Math.max(1, Math.ceil(dist(a, b) / (walk ? 0.45 : 1)));
  let previous;
  for (let i = 0; i <= n; i++) {
    const { x, y } = lerp(a, b, i / n);
    if (ground.inside?.(x, y) === false || ground.roofAt?.(x, y) > 0 || ground.heightAt?.(x, y) < -0.2)
      return false;
    if (walk) {
      if (
        ground.roofAt?.(x + 0.31, y) ||
        ground.roofAt?.(x - 0.31, y) ||
        ground.roofAt?.(x, y + 0.31) ||
        ground.roofAt?.(x, y - 0.31)
      )
        return false;
      const z = ground.sidewalkAt?.(x, y) ?? ground.roadAt?.(x, y) ?? ground.heightAt?.(x, y);
      if (previous !== undefined && Math.abs(previous - z) > 0.34) return false;
      previous = z;
    }
  }
  return true;
}

// Label a sidewalk only when a nearby street runs in the same direction.
function sidewalkName(pts, roads) {
  const a = point(pts[0]),
    b = point(pts.at(-1)),
    mid = lerp(a, b, 0.5);
  let nearest = 17,
    name = 'Vereda';
  const length = dist(a, b);
  for (const road of roads) {
    if (
      Math.abs(mid.x - road.a.x) > nearest + road.length ||
      Math.abs(mid.y - road.a.y) > nearest + road.length
    )
      continue;
    const dot = (b.x - a.x) * (road.b.x - road.a.x) + (b.y - a.y) * (road.b.y - road.a.y);
    if (Math.abs(dot) < 0.85 * length * road.length) continue;
    const d = dist(mid, lerp(road.a, road.b, project(mid, road)));
    if (d < nearest) {
      nearest = d;
      name = road.name;
    }
  }
  return name;
}

function graph(network, walkways, ground, walk) {
  const spans = [],
    ends = [];
  function add(p) {
    return { ...p, edges: [] };
  }
  function connect(a, b, name, forward, reverse, path, checked = false) {
    const length = dist(a, b);
    if (!checked && !passage(ground, a, b, walk)) {
      // Raster corners can protrude into a real sidewalk. Only detour
      // within the width of that sidewalk, with both new legs checked.
      if (walk && path && length > 1) {
        const mid = lerp(a, b, 0.5);
        for (const offset of [0.75, -0.75, 1.5, -1.5]) {
          const via = add({
            x: mid.x + (offset * (b.y - a.y)) / length,
            y: mid.y - (offset * (b.x - a.x)) / length,
          });
          if (!passage(ground, a, via, true) || !passage(ground, via, b, true)) continue;
          connect(a, via, name, true, true, path, true);
          connect(via, b, name, true, true, path, true);
          break;
        }
      }
      return;
    }
    if (forward) a.edges.push({ to: b, length, name });
    if (reverse) b.edges.push({ to: a, length, name });
    if (path && length > 1e-6) spans.push({ a, b, length, name, forward, reverse, path });
  }
  const roads = [];
  if (walk)
    for (const { name, pts } of network) {
      if (!name) continue;
      for (let i = 1; i < pts.length; i++) {
        const a = point(pts[i - 1]),
          b = point(pts[i]),
          length = dist(a, b);
        if (length > 0.01) roads.push({ a, b, length, name });
      }
    }
  const junctions = network
    .filter((r) => r.pts.length)
    .flatMap(({ pts }) => [point(pts[0]), point(pts.at(-1))]);
  for (const path of walk ? walkways : network) {
    const pts = walk ? path : path.pts;
    if (pts.length < 2) continue;
    const rules = walk ? null : streetRules(path);
    if (!walk && rules.direction === 'unknown') continue;
    const name = walk ? sidewalkName(pts, roads) : rules.name || 'Calle';
    const first = add(point(pts[0]));
    let a = first;
    for (let i = 1; i < pts.length; i++) {
      const from = a,
        end = point(pts[i]);
      const n = walk ? Math.max(1, Math.ceil(dist(from, end) / 6)) : 1;
      for (let k = 1; k <= n; k++) {
        const b = add(lerp(from, end, k / n));
        connect(a, b, name, walk || allowsTravel(rules, true), walk || allowsTravel(rules, false), path);
        a = b;
      }
    }
    ends.push({ node: first, path, name }, { node: a, path, name });
  }
  // Street endpoints can differ by centimetres in the municipal export.
  // Crossings join corners near intersections, never arbitrary mid-block
  // pairs. Short links also stitch successive sidewalk fragments together.
  // The sidewalks flanking Rambla at Solano López are 22.37 m apart.
  const joinLimit = walk ? 24 : 2.1;
  for (const [i, { node: a, path, name }] of ends.entries()) {
    for (let j = 0; j < i; j++) {
      const { node: b, path: other } = ends[j];
      if (path === other || Math.abs(a.x - b.x) > joinLimit) continue;
      const d = dist(a, b);
      if (d > joinLimit) continue;
      const crossing = walk && d > 5;
      if (crossing && !junctions.some((p) => dist(a, p) <= 19 && dist(b, p) <= 19)) continue;
      connect(a, b, crossing ? 'Cruce' : name, true, true);
    }
  }
  return spans;
}

// Select one projection per original path, not one per sampled vertex.
// A one-way restriction can't be bypassed by snapping to the next vertex.
function projections(p, spans, limit, ground, walk) {
  const paths = new Map();
  for (const span of spans) {
    const { a, b, path } = span;
    if (
      p.x < Math.min(a.x, b.x) - limit ||
      p.x > Math.max(a.x, b.x) + limit ||
      p.y < Math.min(a.y, b.y) - limit ||
      p.y > Math.max(a.y, b.y) + limit
    )
      continue;
    const t = project(p, span),
      q = lerp(a, b, t);
    const gap = dist(p, q);
    if (gap > limit || gap >= (paths.get(path)?.gap ?? Infinity)) continue;
    if (!passage(ground, p, q, walk)) continue;
    paths.set(path, { span, t, q, gap });
  }
  const sorted = [...paths.values()].sort((a, b) => a.gap - b.gap);
  return sorted.filter(
    (hit) =>
      hit.gap <= sorted[0].gap + (walk ? 5 : 0.5) ||
      (limit === 32 && sorted[0].gap > 1 && hit.gap <= sorted[0].gap + 15 && passage(ground, p, hit.q, true))
  );
}

// Shortest path with a sorted frontier. City streets have very few open
// branches. Stale entries are skipped instead of modifying the queue in place.
function search(start, goal) {
  const best = new Map([[start, 0]]),
    previous = new Map();
  const queue = [{ node: start, cost: 0 }];
  while (queue.length) {
    const { node, cost } = queue.pop();
    if (cost !== best.get(node)) continue;
    if (node === goal) break;
    for (const { to, length, name } of node.edges) {
      const next = cost + length;
      if (next >= (best.get(to) ?? Infinity)) continue;
      previous.set(to, { node, name });
      best.set(to, next);
      let i = queue.length;
      while (i && queue[i - 1].cost < next) i--;
      queue.splice(i, 0, { node: to, cost: next });
    }
  }
  if (!best.has(goal)) return null;
  const points = [],
    streets = [];
  let distance = 0;
  for (let p = goal; p !== start;) {
    const { node, name } = previous.get(p);
    if (p.visible !== false && node.visible !== false && dist(p, node) > 1e-6) {
      if (!points.length) points.push({ x: p.x, y: p.y });
      points.push({ x: node.x, y: node.y });
      streets.push(name);
      distance += dist(p, node);
    }
    p = node;
  }
  if (!points.length) {
    const { x, y } = previous.get(goal).node;
    points.push({ x, y });
  }
  return { points: points.reverse(), streets: streets.reverse(), distance };
}

export function createRouter(network, walkways, ground) {
  const cache = {};
  return (from, to, mode, onMissingProjection) => {
    const walk = mode === 'walk';
    if (!walk && mode !== 'car') return null;
    if (![from?.x, from?.y, to?.x, to?.y].every(Number.isFinite)) return null;
    const spans = (cache[mode] ??= graph(network, walkways, ground, walk));
    const starts = projections(from, spans, walk ? 22 : 9, ground, walk);
    const ends = projections(to, spans, walk ? 22 : 32, ground, walk);
    if (!starts.length || !ends.length) {
      // A missing destination takes precedence, even if neither end projects.
      onMissingProjection?.(ends.length ? 'origin' : 'destination');
      return null;
    }
    if (walk && dist(from, to) <= 6 && passage(ground, from, to, true)) {
      const points = [{ x: from.x, y: from.y }],
        streets = [],
        distance = dist(from, to);
      if (distance > 0) {
        points.push({ x: to.x, y: to.y });
        streets.push('Acceso');
      }
      return { points, streets, distance };
    }
    const start = { ...from, visible: walk, edges: [] };
    const goal = { ...to, visible: walk, edges: [] };
    const undo = [];
    function link(a, b, name) {
      a.edges.push({ to: b, length: dist(a, b), name });
      undo.push(a);
    }
    // Split at both projected positions for this query only. Even if the
    // traveller starts and ends on one span, honour its permitted direction.
    try {
      for (const { span, q, t } of ends) {
        q.edges = [];
        link(q, goal, 'Acceso');
        // Prefer the closest carriageway; a POI near a divided avenue
        // can still be reached on foot from another legal approach.
        if (!walk && dist(q, to) > ends[0].gap + 0.5) q.edges[0].length += 10000;
        if (span.forward || t === 0) link(span.a, q, span.name);
        if (span.reverse || t === 1) link(span.b, q, span.name);
      }
      for (const { span, q, t } of starts) {
        q.edges = [];
        link(start, q, 'Acceso');
        if (span.forward || t === 1) link(q, span.b, span.name);
        if (span.reverse || t === 0) link(q, span.a, span.name);
        for (const end of ends) {
          if (span === end.span && (t === end.t || (t < end.t ? span.forward : span.reverse)))
            link(q, end.q, span.name);
        }
      }
      return search(start, goal);
    } finally {
      for (const node of undo) node.edges.pop();
    }
  };
}
