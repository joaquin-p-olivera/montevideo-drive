import { driverLights, frontAngle } from './driver-intent.mjs';
import * as Geo from './geometry/index.js';
import { cullVehicleBatch } from './cull.js';
import { exitZone, nextBusLeg, queueSnapshot } from './queue-control.mjs';
import { trafficKernel } from './traffic-kernel.mjs';
import { vehicleBody, impactSpeed, trafficContact } from './vehicle-contact.mjs';
import { deflect } from './impact-response.mjs';
import { wheelPose } from './wheel-contact.js';
import { stepDoors } from './bus-doors.js';
import { urbanBus } from './urban-bus.js';
// Light traffic on the real street network, plus traffic lights that cars obey.
import { CAR_COLORS, CAR_MODELS, MovingFleet } from './cars.js';
import { streetRules, allowsTravel } from './street-rules.js';
import { toModel } from './model-space.js';

// Simulation timings in seconds. Both directions go red for clearance.
const GREEN = 18,
  YELLOW = 3,
  CLEAR = 2;
const HALF = GREEN + YELLOW + CLEAR,
  CYCLE = 2 * HALF;
const SNAP = 3; // meters, node snapping for polyline endpoints

function localTime(t, axis) {
  return (((t - axis * HALF) % CYCLE) + CYCLE) % CYCLE;
}

function phase(t, axis) {
  const local = localTime(t, axis);
  return local < GREEN ? 'green' : local < GREEN + YELLOW ? 'yellow' : 'red';
}

// Match the surveyed approaches, including diagonal streets and signals
// installed only along one road at a pedestrian crossing.
function axisFor(group, [dx, dy]) {
  let best = -1,
    axis;
  for (const l of group.heads) {
    const alignment = Math.abs(dx * Math.cos(l.heading) + dy * Math.sin(l.heading));
    if (alignment > best) {
      best = alignment;
      axis = l.axis;
    }
  }
  return best >= Math.hypot(dx, dy) * Math.SQRT1_2 ? axis : 1 - axis;
}

// ---------- traffic lights ----------

// One indexed assembly per head. The open bottom of each hood keeps
// the lens visible from below, including from a car at the stop line.
function signalHead() {
  const parts = [Geo.box(0.32, 0.94, 0.26)];
  for (const y of [-0.3, 0, 0.3]) {
    parts.push(
      Geo.annulus(0.1, 0.133, 20).translate(0, y, 0.14),
      Geo.cylinder(0.129, 0.129, 0.16, 12, 1, true, Math.PI / 2, Math.PI)
        .rotateX(Math.PI / 2)
        .translate(0, y, 0.21)
    );
  }
  return Geo.combine(parts);
}

function mastArm() {
  // Unit span, scaled along X. Hanger meets the top of the head at -0.13 m.
  const brace = new Geo.Streams();
  brace.setAttribute('position', new Geo.Floats([0, 0, 0, 0.13, 0, 0, 0, -0.53, 0], 3));
  brace.setIndex([0, 1, 2]);
  brace.computeVertexNormals();
  brace.setAttribute('uv', new Geo.Floats([0, 0, 1, 0, 0, 1], 2));
  return Geo.combine([
    Geo.cylinder(0.055, 0.055, 1, 10)
      .rotateZ(Math.PI / 2)
      .translate(0.5, 0, 0),
    Geo.box(0.02, 0.18, 0.105).translate(1, -0.08, 0),
    brace,
  ]);
}

// Intersect a transverse line through the post with the same asphalt and
// concrete triangles used for rendering. The street graph alone misses
// medians and changes in width near corners. Run once at scene creation.
function roadSection(a, x, y, dx, dy) {
  const p = a.road_pos,
    spans = [];
  for (const idx of [a.road_idx, a.road_concrete_idx]) {
    if (!idx) continue;
    for (let i = 0; i < idx.length; i += 3) {
      const u = 3 * idx[i],
        v = 3 * idx[i + 1],
        w = 3 * idx[i + 2];
      if (
        Math.min(p[u], p[v], p[w]) > x + 25 ||
        Math.max(p[u], p[v], p[w]) < x - 25 ||
        Math.min(p[u + 1], p[v + 1], p[w + 1]) > y + 25 ||
        Math.max(p[u + 1], p[v + 1], p[w + 1]) < y - 25
      )
        continue;
      const cuts = [];
      for (let k = 0; k < 3; k++) {
        const j = 3 * idx[i + k],
          b = 3 * idx[i + ((k + 1) % 3)];
        const ax = p[j] - x,
          ay = p[j + 1] - y,
          bx = p[b] - x,
          by = p[b + 1] - y;
        const h = ax * dy - ay * dx,
          f = bx * dy - by * dx;
        if (h > 0 === f > 0) continue;
        const t = h / (h - f);
        cuts.push((ax + t * (bx - ax)) * dx + (ay + t * (by - ay)) * dy);
      }
      if (cuts.length === 2) spans.push(cuts.sort((a, b) => a - b));
    }
  }
  const merged = [];
  for (const [lo, hi] of spans.sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && lo <= last[1] + 0.02) last[1] = Math.max(last[1], hi);
    else merged.push([lo, hi]);
  }
  return merged;
}

function placeSignal(l, arrays, ground) {
  // The lenses face approaching drivers. Their right in east/north
  // coordinates is (-sin, cos), so the arm always points the other way.
  const dx = Math.sin(l.heading),
    dy = -Math.cos(l.heading);
  const spans = roadSection(arrays, l.x, l.y, dx, dy);
  const span = spans
    .filter(([lo, hi]) => hi > 0 && hi - lo > 2 && lo < 4)
    .sort(([a], [b]) => Math.abs(a) - Math.abs(b))[0];
  let reach = 0;
  if (span) {
    const [lo, hi] = span;
    const shift = lo - 0.9;
    l.x += dx * shift;
    l.y += dy * shift;
    l.z = ground.heightAt(l.x, l.y);
    reach = Math.min(6.5, 0.9 + (hi - lo) * 0.25);
  }
  l.arm = reach;
  l.hx = l.x + dx * reach;
  l.hy = l.y + dy * reach;
  l.hz = l.z + (l.arm ? 5.1 : 3.75);
}

export class TrafficLights {
  constructor(lights, arrays, ground) {
    this.items = lights.map(([x, y, z, heading, group, axis]) => ({
      x,
      y,
      z,
      heading,
      group,
      axis,
      offset: (group * 7.3) % CYCLE,
    }));
    const n = this.items.length;
    for (const l of this.items) placeSignal(l, arrays, ground);
    const masts = this.items.filter((l) => l.arm);
    // Rivera / Solano, March 2025. A second face on the same post
    // remains visible to cars stopped under the overhead arm.
    const repeaters = this.items.filter((l) => l.group === 34);
    const faces = n + repeaters.length;
    const dark = new Geo.Finish({
      side: Geo.doubleSide,
      color: 0x2b2f33,
      roughness: 0.6,
      metalness: 0.4,
    });
    this.poles = new Geo.Batch(Geo.cylinder(0.07, 0.09, 1, 8).translate(0, 0.5, 0), dark, n);
    this.poles.name = 'signal-poles';
    this.heads = new Geo.Batch(signalHead(), dark.clone(), faces);
    this.arms = new Geo.Batch(mastArm(), dark, Math.max(masts.length, 1));
    this.heads.material.color.set(0xffffff);
    this.arms.count = masts.length;
    const lamp = Geo.disc(0.1, 12);
    this.lamps = ['red', 'yellow', 'green'].map((c, k) => {
      const mat = new Geo.Finish({ toneMapped: false, fog: false });
      const m = new Geo.Batch(lamp.clone().translate(0, 0.3 - k * 0.3, 0.145), mat, faces);
      m.instanceColor = new Geo.Attribute(new Float32Array(faces * 3), 3);
      return m;
    });
    const mtx = new Geo.Pose(),
      q = new Geo.Rotation(),
      one = new Geo.Point(1, 1, 1);
    let a = 0,
      nextFace = n;
    this.items.forEach((l, i) => {
      // local +Z (lamp face) must point along the signal heading
      const dir = new Geo.Point(Math.cos(l.heading), 0, -Math.sin(l.heading)); // face the approaching traffic
      q.setFromUnitVectors(new Geo.Point(0, 0, 1), dir);
      const poleH = l.arm ? 5.8 : 4.2;
      mtx.compose(toModel(l.x, l.y, l.z), q, new Geo.Point(1, poleH, 1));
      this.poles.setMatrixAt(i, mtx);
      mtx.compose(toModel(l.hx, l.hy, l.hz), q, one);
      this.heads.setMatrixAt(i, mtx);
      // Ochre casings on the Rambla (Mapillary 1564504251822543, 1997817994231226)
      // and at Rivera / Solano (March 2025 street reference).
      const ochre = l.group === 86 || l.group === 90 || l.group === 34;
      this.heads.setColorAt(i, new Geo.Pigment(ochre ? 0xd69743 : 0x343638));
      for (const m of this.lamps) m.setMatrixAt(i, mtx);
      if (l.group === 34) {
        l.repeater = nextFace++;
        const pos = toModel(l.x, l.y, l.z + 3.05).addScaledVector(dir, 0.23);
        mtx.compose(pos, q, one);
        this.heads.setMatrixAt(l.repeater, mtx);
        this.heads.setColorAt(l.repeater, new Geo.Pigment(0xd69743));
        for (const m of this.lamps) m.setMatrixAt(l.repeater, mtx);
      }
      if (l.arm) {
        const ang = Math.atan2(l.hy - l.y, l.hx - l.x);
        const qa = new Geo.Rotation().setFromAxisAngle(new Geo.Point(0, 1, 0), ang);
        mtx.compose(toModel(l.x, l.y, l.z + 5.7), qa, new Geo.Point(l.arm, 1, 1));
        this.arms.setMatrixAt(a++, mtx);
      }
    });
    this.poles.castShadow = this.heads.castShadow = this.arms.castShadow = true;
    this.meshes = [this.poles, this.heads, this.arms, ...this.lamps];
    // Green lower pole sleeves visible in the March 2025 Rivera references.
    if (repeaters.length) {
      const sleeves = new Geo.Batch(
        Geo.cylinder(0.091, 0.098, 2.45, 10).translate(0, 1.225, 0),
        new Geo.Finish({ color: 0x33713a, roughness: 0.64 }),
        repeaters.length
      );
      repeaters.forEach((l, i) => sleeves.setMatrixAt(i, mtx.makeTranslation(l.x, l.z, -l.y)));
      sleeves.receiveShadow = true;
      this.meshes.push(sleeves);
    }
    this.colors = {
      red: new Geo.Pigment(1, 0.12, 0.08),
      yellow: new Geo.Pigment(1, 0.7, 0.05),
      green: new Geo.Pigment(0x00ff62),
      off: new Geo.Pigment(0x141918),
    };
    this.groups = new Map();
    for (const l of this.items) {
      if (!this.groups.has(l.group))
        this.groups.set(l.group, { x: 0, y: 0, n: 0, offset: l.offset, heads: [] });
      const g = this.groups.get(l.group);
      g.x += l.x;
      g.y += l.y;
      g.n++;
      g.heads.push(l);
    }
    for (const g of this.groups.values()) {
      g.x /= g.n;
      g.y /= g.n;
    }
    this.update(0);
    console.info('[traffic] lights', n, 'intersections', this.groups.size);
  }

  update(t) {
    let changed = false;
    this.items.forEach((l, i) => {
      const p = phase(t + l.offset, l.axis);
      if (l.state === p) return;
      l.state = p;
      changed = true;
      this.lamps.forEach((m, k) => {
        const color = ['red', 'yellow', 'green'][k] === p ? this.colors[p] : this.colors.off;
        m.setColorAt(i, color);
        if (l.repeater !== undefined) m.setColorAt(l.repeater, color);
      });
    });
    if (changed) for (const m of this.lamps) m.instanceColor.needsUpdate = true;
  }

  groupAt(x, y) {
    let nearest = null,
      distance = 17; // includes split nodes on divided avenues
    for (const g of this.groups.values()) {
      const d = Math.hypot(g.x - x, g.y - y);
      if (d < distance) {
        nearest = g;
        distance = d;
      }
    }
    return nearest;
  }

  stateAt(x, y, dir, t) {
    const g = this.groupAt(x, y);
    return g ? phase(t + g.offset, axisFor(g, dir)) : null;
  }

  // Pedestrians travel parallel to the green axis. Require enough time
  // to finish before yellow. Uncontrolled crossings are handled by gap checks.
  canCross(x, y, dir, t, duration = 0) {
    const g = this.groupAt(x, y);
    if (!g) return null;
    const local = localTime(t + g.offset, axisFor(g, dir));
    return local < GREEN && local + duration <= GREEN;
  }
}

// ---------- street graph ----------

export function buildGraph(network) {
  const nodes = new Map(),
    edges = [];
  const key = (p) => `${Math.round(p[0] / SNAP)},${Math.round(p[1] / SNAP)}`;
  const node = (p) => {
    const k = key(p);
    if (!nodes.has(k)) nodes.set(k, { id: k, x: p[0], y: p[1], out: [] });
    return nodes.get(k);
  };
  for (const r of network) {
    const rules = streetRules(r);
    if (rules.direction === 'unknown' && !r.two_way && !r.major) continue;
    const pts = r.pts;
    const lengths = [0];
    for (let i = 1; i < pts.length; i++)
      lengths.push(lengths[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const a = node(pts[0]),
      b = node(pts[pts.length - 1]);
    const both = rules.direction === 'both';
    const lane =
      both && !r.lane
        ? Math.min(r.width / 4, 2.2)
        : (r.lane ??
          (r.median > 0.5 ? r.median / 2 + r.width / 2 : r.two_way ? Math.min(r.width / 4, 2.2) : 0));
    const speed = r.major ? 11 : 7.5;
    const e = {
      rules,
      major: Boolean(r.major),
      pts,
      lengths,
      length: lengths[lengths.length - 1],
      a,
      b,
      lane,
      speed,
    };
    edges.push(e);
    if (allowsTravel(rules, true) ?? true) a.out.push({ edge: e, forward: true });
    if (allowsTravel(rules, false) ?? (r.two_way || r.median > 0.5)) b.out.push({ edge: e, forward: false });
  }
  // A one-way exit at the map boundary cannot be used as a U-turn.
  // Remove paths leading to such sinks before choosing initial routes.
  let changed;
  do {
    changed = false;
    for (const node of nodes.values()) {
      const n = node.out.length;
      node.out = node.out.filter(({ edge, forward }) => (forward ? edge.b : edge.a).out.length);
      if (node.out.length < n) changed = true;
    }
  } while (changed);
  const routes = [...nodes.values()].flatMap((node) => node.out);
  return { nodes: [...nodes.values()], edges, routes };
}

export function pointAt(edge, s, forward) {
  const d = forward ? s : edge.length - s;
  const L = edge.lengths,
    P = edge.pts;
  let i = 1;
  while (i < L.length - 1 && L[i] < d) i++;
  const t = (d - L[i - 1]) / Math.max(L[i] - L[i - 1], 1e-6);
  const p0 = P[i - 1],
    p1 = P[i];
  let dx = p1[0] - p0[0],
    dy = p1[1] - p0[1];
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  if (!forward) {
    dx = -dx;
    dy = -dy;
  }
  return {
    x: p0[0] + (p1[0] - p0[0]) * t,
    y: p0[1] + (p1[1] - p0[1]) * t,
    z: p0[2] + (p1[2] - p0[2]) * t,
    dx,
    dy,
  };
}

const setback = 10;
function junctionKeys(graph, lights) {
  // Leave room for the swept turn at uncontrolled corners. Where two
  // approaches are too close for a waiting sedan to clear the first
  // crossing, serialize them with one lock. Do not merge road topology
  // or signal phases. Only anchors accept neighbors to avoid chaining locks.
  const spacing = setback + exitZone + 4;
  const cells = new Map();
  const keys = new Map();
  for (const node of graph.nodes) {
    const signal = lights?.groupAt?.(node.x, node.y);
    if (signal) {
      keys.set(node, signal);
      continue;
    }
    const x = Math.floor(node.x / spacing);
    const y = Math.floor(node.y / spacing);
    let best = spacing,
      partner;
    for (let i = x - 1; i <= x + 1; i++) {
      for (let j = y - 1; j <= y + 1; j++) {
        const candidate = cells.get(i + ',' + j);
        if (!candidate) continue;
        for (const other of candidate) {
          const d = Math.hypot(node.x - other.x, node.y - other.y);
          if (d < best) {
            partner = other;
            best = d;
          }
        }
      }
    }
    if (!partner) {
      const cell = x + ',' + y;
      if (!cells.has(cell)) cells.set(cell, new Set());
      cells.get(cell).add(node);
    }
    keys.set(node, partner ?? node);
  }
  return keys;
}

// Some marked crossings lie inside an uninterrupted graph edge. Use
// the opposing signal pair's midpoint and the same 3 m setback as the
// painted crossing. Leave junctions and their queue locks at the nodes.
function midblock(edge, forward, lights) {
  for (const [id, group] of lights?.groups ?? []) {
    if (id < 1000) continue;
    let best = 10,
      station;
    for (let i = 1; i < edge.pts.length; i++) {
      const [x, y] = edge.pts[i - 1];
      const length = edge.lengths[i] - edge.lengths[i - 1];
      if (!length) continue;
      const dx = (edge.pts[i][0] - x) / length,
        dy = (edge.pts[i][1] - y) / length;
      const along = Geo.scalar.clamp((group.x - x) * dx + (group.y - y) * dy, 0, length);
      const distance = Math.hypot(group.x - x - along * dx, group.y - y - along * dy);
      if (distance >= best) continue;
      best = distance;
      station = edge.lengths[i - 1] + along;
    }
    // Node matching already handles the Rivera crossing. Require room
    // for a full approach on either side of an interior stop.
    if (!(station > 35 && station < edge.length - 35)) continue;
    const s = forward ? station : edge.length - station;
    const { dx, dy } = pointAt(edge, s, forward);
    if (!group.heads.some((l) => -dx * Math.cos(l.heading) - dy * Math.sin(l.heading) > 0.9)) continue;
    return { finish: group, end: group, dx, dy, stop: s - 3 };
  }
}

// Precompute approach vectors from the last 12 m, not the last snapped
// vertex (e.g. the Solano approach to Rivera jogs west at the very end).
// A split boulevard crossing has two graph nodes but just one signal group.
function junctions(graph, lights) {
  const gates = new Map();
  const keys = junctionKeys(graph, lights);
  const spurs = new Set();
  for (const { edge, forward } of graph.routes) {
    const end = forward ? edge.b : edge.a;
    const from = forward ? edge.a : edge.b;
    const start = keys.get(from),
      finish = keys.get(end);
    const p = pointAt(edge, Math.max(0, edge.length - 12), forward);
    const q = pointAt(edge, edge.length, forward);
    const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const dx = (q.x - p.x) / length,
      dy = (q.y - p.y) / length;
    // Leave additional turning space where three or more uncontrolled
    // departures meet (e.g. Pérez Gomar). Signal geometry still takes priority, with
    // 7 m if the signal lacks a matching approach face.
    let line = !finish.heads && end.out.length >= 3 ? setback : 7,
      alignment = 0.75;
    // A short median link shares this lock. Its transverse lane can
    // extend farther than the default setback, trapping a vehicle in
    // the lock against the very queue waiting for it to clear.
    if (!finish.heads && start !== finish && end.out.length === 1) {
      // A snapped dead end can run through the shared junction before
      // doubling back (Mahoma at Asturias). Queue before that crossing.
      if (end !== finish && finish.out?.length === 2 && end.out[0].edge === edge && edge.pts.length > 2) {
        const [x, y] = edge.pts.at(forward ? -2 : 1);
        const spur = Math.hypot(x - q.x, y - q.y);
        if (spur > setback - line && Math.hypot(x - finish.x, y - finish.y) < 1) {
          line += spur;
          spurs.add(finish);
        }
      }
      for (const exit of end.out) {
        const other = exit.forward ? exit.edge.b : exit.edge.a;
        if (keys.get(other) === finish && exit.edge.lane >= 7) line = Math.max(line, exit.edge.lane + 3);
      }
    }
    for (const l of finish.heads ?? []) {
      const dot = -dx * Math.cos(l.heading) - dy * Math.sin(l.heading);
      if (dot <= alignment) continue;
      alignment = dot;
      line = Math.max(3, (q.x - l.x) * dx + (q.y - l.y) * dy);
    }
    if (
      finish.heads &&
      start !== finish &&
      line >= 10 &&
      edge.length > 24 &&
      end.out.every((o) => o.edge.length > 24)
    ) {
      (edge.turnLead ??= [0, 0])[+forward] = 5;
      for (const exit of end.out) (exit.edge.turnExit ??= [false, false])[+exit.forward] = true;
    }
    // At a wide unsignalled median dead end (Leopardi), the only
    // departure is the opposite lane. Start 4.4 m early so
    // the semicircle straddles the end of the paved link.
    let turnaround;
    if (
      start === finish &&
      !finish.heads &&
      edge.pts.length === 2 &&
      edge.lane >= 7 &&
      edge.length > edge.lane &&
      end.out.length === 1 &&
      end.out[0].edge === edge
    ) {
      const radius = edge.lane,
        lead = 4.4;
      (edge.turnLead ??= [0, 0])[+forward] = lead;
      const length = Math.PI * radius;
      turnaround = {
        ...pointAt(edge, edge.length - lead, forward),
        radius,
        speed: 7,
        length,
        offset: length - lead,
      };
    }
    if (!gates.has(edge)) gates.set(edge, []);
    const crossing = midblock(edge, forward, lights);
    gates.get(edge)[+forward] = { start, finish, end, from, dx, dy, line, crossing, turnaround };
  }
  // Also leave the returning vehicle room when it wins the lock first.
  for (const pair of gates.values()) {
    for (const gate of pair) {
      if (gate && spurs.has(gate.end) && gate.start !== gate.finish) gate.line = Math.max(gate.line, setback);
    }
  }
  // The centreline endpoints of a divided boulevard coincide but the
  // lane endpoints do not. Precompute the perpendicular joins
  // to a wide turnaround, keeping the through route selectable as usual.
  for (const { edge, forward } of graph.routes) {
    const gate = gates.get(edge)[+forward];
    // Rivera westbound across the median at Batlle y Ordóñez. The signal
    // already owns both endpoints. Preserve the choice of going straight
    // until the actual exit, then follow the selected lane.
    if (
      gate.start === gate.finish &&
      gate.finish.heads &&
      edge.rules.name === 'AV GRAL RIVERA' &&
      Math.hypot(gate.end.x + 385.43, gate.end.y - 22.23) < 1
    ) {
      const exit = gate.end.out.find(
        (o) =>
          o.edge.rules.name === 'BV JOSE BATLLE Y ORDOÑEZ' && (o.forward ? o.edge.b : o.edge.a).y < gate.end.y
      );
      if (exit) {
        // The long entry tangent leaves braking distance before the apex.
        const station = 4;
        const a = lanePoint({ edge, forward, s: edge.length });
        const b = lanePoint({ ...exit, s: station });
        gate.corner = { exit, curve: medianJoin(a, b, station, 42, 17, 4.5) };
        // The divided lane ends 7.45 m off the next Rivera centreline.
        // Blend onto the single westbound lane across the paved taper.
        const through = gate.end.out.find(
          (o) => o.edge !== edge && o.edge.rules.name === edge.rules.name && o.edge.lane === 0
        );
        if (through) {
          const join = 18;
          const target = lanePoint({ ...through, s: join });
          gate.through = { exit: through, curve: medianJoin(a, target, join, 39, 23, 5.6) };
        }
      }
    }
    if (edge.pts.length !== 2 || gate.turnaround || gate.finish.heads) continue;
    for (const exit of gate.end.out) {
      if (exit.edge === edge || exit.edge.pts.length !== 2) continue;
      // The opposite carriageway feeds the return lane directly
      // (Batlle y Ordóñez into Leopardi). Keep its existing stop line
      // and only join after the driver has acquired the shared lock.
      const reverse = gates.get(exit.edge)?.[+!exit.forward]?.turnaround;
      if (reverse && gate.end.out.length === 1 && gate.start !== gate.finish) {
        const lead = 0.5;
        const a = lanePoint({ edge, forward, s: edge.length - lead });
        const b = lanePoint({ ...exit, s: 3 });
        if (Math.abs(a.dx * b.dx + a.dy * b.dy) > 0.1) continue;
        gate.join = { exit, curve: medianJoin(a, b, 3, 19, 6.5, 5.2) };
        (edge.turnLead ??= [0, 0])[+forward] = lead;
        continue;
      }
      const incoming = gates.get(exit.edge)?.[+exit.forward]?.turnaround;
      const outgoing = gates.get(edge)[+!forward]?.turnaround;
      const terminal = incoming ?? outgoing;
      if (!terminal || (incoming && edge.lane !== terminal.radius)) continue;
      const alternatives = gate.end.out.filter((o) => o !== exit && o.edge !== edge);
      if (alternatives.length > (incoming ? 1 : 0) || alternatives.some((o) => o.edge.length <= 24)) continue;
      // The two paved corners are asymmetric. Distances and Hermite
      // tangents in metres keep the four tyres inside the swept turns.
      const lead = incoming ? 2 : 3;
      const station = incoming ? 3.5 : 0;
      const a = lanePoint({ edge, forward, s: edge.length - lead });
      const b = lanePoint({ ...exit, s: station });
      if (Math.abs(a.dx * b.dx + a.dy * b.dy) > 0.1) continue;
      const speed = incoming ? 6.8 : 5.3;
      const curve = medianJoin(a, b, station, incoming ? 16 : 8, incoming ? 17 : 16, speed);
      // The through route also merges across the narrowing median.
      const through = alternatives[0];
      const merge = through && medianJoin(a, lanePoint({ ...through, s: 10.5 }), 10.5, 15.5, 16, speed);
      gate.join = { exit, curve, merge };
      (edge.turnLead ??= [0, 0])[+forward] = lead;
    }
  }
  return gates;
}

// A pilot service on the contiguous, verified two-way section of Rivera.
// Follow the original polyline, including its grade. Project the municipal
// boarding point onto the approach and align the forward door with it.
export function riveraService(graph, stops) {
  const stop = stops.find(([x, y]) => Math.hypot(x - 147.58, y - 353.43) < 0.25);
  if (!stop) return null;
  const legs = graph.routes.filter(
    ({ edge, forward }) =>
      edge.rules.name === 'AV GRAL RIVERA' &&
      edge.rules.direction === 'both' &&
      (forward ? edge.a.x > edge.b.x : edge.b.x > edge.a.x)
  );
  const start = (leg) => (leg.forward ? leg.edge.a : leg.edge.b);
  const end = (leg) => (leg.forward ? leg.edge.b : leg.edge.a);
  let best = 12,
    approach;
  for (const leg of legs)
    for (let s = 6; s < leg.edge.length - 6; s += 0.25) {
      const p = pointAt(leg.edge, s, leg.forward);
      const d = Math.hypot(stop[0] - p.x, stop[1] - p.y);
      if (d < best && (stop[0] - p.x) * p.dy - (stop[1] - p.y) * p.dx > 0) {
        best = d;
        approach = { ...leg, boarding: s - 5 };
      }
    }
  if (!approach) return null;
  const path = [approach];
  let next;
  while ((next = legs.find((l) => start(l) === end(path.at(-1))))) path.push(next);
  while ((next = legs.find((l) => end(l) === start(path[0])))) path.unshift(next);
  return { path, approach };
}

// ---------- moving cars ----------

// Transfer to the next route after the stop line, at the start of
// the bend. Station on the approach remains actual lane distance.
const turnLength = 9;
function turnLead(car) {
  return car.bus || car.heading == null ? 0 : (car.edge.turnLead?.[+car.forward] ?? 0);
}

function lanePoint(car) {
  const s = car.s;
  const p = pointAt(car.edge, Math.min(s, car.edge.length), car.forward);
  const pullIn =
    car.bus && car.boarding !== undefined ? 1 - Geo.scalar.smoothstep(Math.abs(s - car.boarding), 1, 13) : 0;
  const offset = car.bus ? 1.62 + 2.06 * pullIn : car.edge.lane;
  // A raw segment normal jumps at every polyline vertex. Use a centred
  // tangent for both lane offset and steering. Keep the bus stop path exact.
  if (!car.bus && car.edge.pts.length > 2) {
    const back = pointAt(car.edge, Math.max(s - 2, 0), car.forward);
    const front = pointAt(car.edge, Math.min(s + 2, car.edge.length), car.forward);
    const dx = front.x - back.x,
      dy = front.y - back.y;
    const len = Math.hypot(dx, dy);
    if (len > 0.01) {
      p.dx = dx / len;
      p.dy = dy / len;
    }
  }
  p.x += p.dy * offset; // keep right
  p.y -= p.dx * offset;
  return p;
}

function curvePoint({ a, b, tangent, endTangent }, t, p) {
  const r = 1 - t;
  // Cubic Hermite with lane tangents at both ends.
  const h = t * t * (3 - 2 * t);
  const u = tangent * t * r * r,
    v = -endTangent * r * t * t;
  p.x = a.x + h * (b.x - a.x) + u * a.dx + v * b.dx;
  p.y = a.y + h * (b.y - a.y) + u * a.dy + v * b.dy;
  p.dx = 6 * t * r * (b.x - a.x) + tangent * r * (1 - 3 * t) * a.dx + endTangent * t * (3 * t - 2) * b.dx;
  p.dy = 6 * t * r * (b.y - a.y) + tangent * r * (1 - 3 * t) * a.dy + endTangent * t * (3 * t - 2) * b.dy;

  return p;
}

// Invert arc length on the short Hermite join. The inverse slopes
// (dt/ds) keep the speed continuous between table samples.
const segments = 64;
function turnCurve(a, b, tangent = turnLength, endTangent = tangent) {
  const table = new Float64Array(2 * (segments + 1));
  const curve = { a, b, table, tangent, endTangent };
  let length = 0,
    x = a.x,
    y = a.y;
  const p = {};
  for (let i = 0; i <= segments; i++) {
    curvePoint(curve, i / segments, p);
    length += Math.hypot(p.x - x, p.y - y);
    table[2 * i] = length;
    table[2 * i + 1] = 1 / Math.max(0.01, Math.hypot(p.dx, p.dy));
    x = p.x;
    y = p.y;
  }
  curve.length = length;
  curve.offset = length - turnLength;
  return curve;
}

// Use signed distance to the receiving lane. A long bend must not
// release the crossing lock before the car has actually cleared it.
function medianJoin(a, b, station, startTangent, endTangent, speed) {
  const curve = turnCurve(a, b, startTangent, endTangent);
  curve.before = curve.length - station;
  curve.offset = 0;
  curve.speed = speed;
  return curve;
}

function parameter({ table }, s) {
  let lo = 0,
    hi = segments;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (table[2 * mid] < s) lo = mid;
    else hi = mid;
  }
  const span = table[2 * hi] - table[2 * lo];
  const u = (s - table[2 * lo]) / span,
    r = 1 - u;
  return (
    (lo + u * u * (3 - 2 * u)) / segments + span * u * r * (r * table[2 * lo + 1] - u * table[2 * hi + 1])
  );
}

function turnaroundPoint({ x, y, dx, dy, radius }, s) {
  const angle = s / radius;
  const c = Math.cos(angle),
    r = Math.sin(angle);
  const tx = c * dx - r * dy,
    ty = r * dx + c * dy;
  return { x: x + radius * ty, y: y - radius * tx, dx: tx, dy: ty };
}

function lanePose(car, dt) {
  const curve = car.bend;
  const p = curve?.radius
    ? turnaroundPoint(curve, car.s)
    : curve
      ? curvePoint(curve, parameter(curve, car.s + (curve.before ?? 0)), {})
      : lanePoint(car);
  // Steer along the tangent of the lateral pull-in, including the
  // opposite steering input on departure from the stop.
  let want = Math.atan2(p.dy, p.dx);
  if (car.bus && car.boarding !== undefined) {
    const u = Geo.scalar.clamp((Math.abs(car.s - car.boarding) - 1) / 12, 0, 1);
    want += Math.atan((2.06 * 6 * u * (1 - u)) / 12) * Math.sign(car.s - car.boarding);
  }
  const previous = (car.heading ?? want) - (car.deflection?.yaw ?? 0);
  let d = want - previous;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return { x: p.x, y: p.y, heading: previous + d * (curve ? 1 : Math.min(1, dt * 6)), d };
}

function advancePose(car, dt, lead, gates) {
  let next = lanePose(car, dt);
  // The graph measures the centreline. On offset lanes a metre of
  // that polyline can move a vehicle more or less than one metre.
  // Correct small station errors adjacent to the join, respecting
  // stop lines and leaving contacts and deflections to their solvers.
  const e = car.edge;
  if (
    !car.bus &&
    !car.bend &&
    !car.deflection &&
    car.body &&
    car.v > 0 &&
    dt > 0 &&
    ((lead && e.length - car.s < 32) || (e.turnExit?.[+car.forward] && car.s < 32))
  ) {
    const target = car.v * dt;
    const station = car.s;
    const gate = gates.get(e)[+car.forward];
    const line = e.length - Math.min(gate.line + car.body.half, e.length * 0.8);
    if (Math.abs(station - line) < 1e-6) return next;
    const end = Math.min(lead ? e.length - lead : e.length, station <= line ? line : Infinity);
    for (let step = 0; step < 2; step++) {
      const error = target - Math.hypot(next.x - car.body.x, next.y - car.body.y);
      if (Math.abs(error) < 1e-6 || Math.abs(error) > target * 0.1) break;
      const corrected = car.s + error;
      if (corrected >= end) break;
      car.s = corrected;
      next = lanePose(car, dt);
    }
  }
  return next;
}

export class Traffic {
  constructor(
    network,
    models,
    lights,
    count,
    ground,
    stops = [],
    buses = count > 0,
    FleetType = MovingFleet
  ) {
    this.graph = buildGraph(network);
    this.gates = junctions(this.graph, lights);
    this.lights = lights;
    this.ground = ground;
    let seed = 99;
    this.rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const usable = this.graph.routes.filter(({ edge }) => edge.length > 25);
    const names = CAR_MODELS.filter((n) => models[n]);
    this.cars = [];
    for (let i = 0; i < Math.min(count, usable.length); i++) {
      const { edge, forward } = usable[Math.floor(this.rnd() * usable.length)];
      this.cars.push({
        edge,
        forward,
        s: this.rnd() * edge.length * 0.8,
        v: edge.speed,
        model: names[i % names.length],
        heading: null,
      });
    }
    this.fleets = new Map();
    for (const name of names) {
      const mine = this.cars.filter((c) => c.model === name);
      if (!mine.length) continue;
      const fleet = new FleetType(
        models[name],
        mine.map((_, k) => CAR_COLORS[(k * 3 + name.length) % CAR_COLORS.length])
      );
      mine.forEach((c, k) => {
        c.fleet = fleet;
        c.slot = k;
      });
      this.fleets.set(name, fleet);
    }
    this.meshes = [...this.fleets.values()].flatMap((f) => f.meshes ?? []);
    for (const mesh of this.meshes) cullVehicleBatch(mesh);
    const service = buses && models.sedan?.glass && riveraService(this.graph, stops);
    if (service) {
      const { path, approach } = service;
      const mesh = urbanBus();
      const bus = {
        ...approach,
        path,
        mesh,
        bus: true,
        s: approach.boarding,
        v: 0,
        heading: null,
        wait: 6,
        served: true,
      };
      this.meshes.push(mesh);
      this.cars.push(bus);
    }
    this.kernel = trafficKernel(this.graph);
    this.leaders = this.kernel.leaders;
    console.info(
      '[traffic] graph nodes',
      this.graph.nodes.length,
      'edges',
      this.graph.edges.length,
      'cars',
      this.cars.length
    );
  }

  // A car may enter on green and turn across a pedestrian's parallel
  // green. Only register departure lanes which intersect a marked path.
  watchCrossing(person, crowd) {
    const { path } = person;
    const group = this.lights?.groups?.get(path.group);
    if (!group) return;
    for (const { edge, forward } of this.graph.routes) {
      const gate = this.gates.get(edge)[+forward];
      if (gate.start !== group || gate.start === gate.finish) continue;
      const { x, y, dx, dy } = pointAt(edge, 0, forward);
      const along = (path.x - x) * dx + (path.y - y) * dy;
      const across = (path.x - x) * dy - (path.y - y) * dx;
      if (
        along < 6 ||
        along > 16 ||
        Math.abs(across - edge.lane) > path.length / 2 ||
        Math.abs(dx * path.dir[0] + dy * path.dir[1]) > 0.35
      )
        continue;
      gate.yieldTo = {
        finish: path,
        dx,
        dy,
        stop: along - 3,
        occupied: () =>
          person.s > path.lengths[path.start] &&
          person.s < path.lengths[path.end] &&
          crowd.people.includes(person),
      };
    }
  }

  attachPlayer(player, parked = []) {
    this.player = player;
    player.vehicleShape = vehicleBody(0, 0, 0, player.vehicle ?? 'sedan');
    player.vehicles = [...parked];
    for (const car of this.cars) {
      car.bend = null;
      const { x, y, heading } = lanePose(car, 0);
      car.body = vehicleBody(x, y, heading, car.bus ? 'bus' : car.model, car);
      player.vehicles.push(car.body);
    }
  }

  // Graph-only route checks have no traffic. Live updates pass a shared queue snapshot.
  nextEdge(car, eye, fits = () => true) {
    if (car.bus) {
      const next = nextBusLeg(car);
      Object.assign(car, next, { s: car.s - car.edge.length, boarding: next.boarding, served: false });
      if (next === car.path[0]) car.heading = null;
      return;
    }
    const end = car.forward ? car.edge.b : car.edge.a;
    const options = end.out.filter((o) => o.edge !== car.edge);
    // A short median link with no legal exit (Rambla/Solano) otherwise
    // U-turns forever inside the same crossing. Recycle a completed trip
    // on a free legal lane, preferring positions away from the camera.
    const gate = this.gates?.get(car.edge)?.[+car.forward];
    if (!options.length && gate && gate.start === gate.finish && gate.start.heads) {
      const routes = this.graph.routes;
      const first = Math.floor(this.rnd() * routes.length);
      for (let i = 0; i < routes.length; i++) {
        const { edge, forward } = routes[(i + first) % routes.length];
        if (edge.length < 80) continue;
        const s = edge.length / 2;
        const p = pointAt(edge, s, forward);
        if (eye && Math.hypot(p.x - eye.x, p.y + eye.z) < 90) continue;
        if (this.cars.some((o) => o.edge === edge && o.forward === forward && Math.abs(o.s - s) < 20))
          continue;
        Object.assign(car, { edge, forward, s, heading: null, v: edge.speed });
        return;
      }
    }
    // Prefer a receiving lane with room at the instant of turning. Keep
    // the legal fallback for vehicles already past the line (including
    // median links), which must never wait in the junction.
    const pick = options.length ? this.kernel.turn(car, options, fits, this.rnd()) : end.out[0];
    const lead = turnLead(car);
    const entry = car.edge.length - lead;
    // A late exit has no lead. Carry this step's remaining distance onto
    // its signed station so the existing lock covers the entire bend.
    const corner = gate?.corner;
    if (corner && pick === corner.exit) car.bend = corner.curve;
    else if (gate?.through && pick === gate.through.exit) car.bend = gate.through.curve;
    else if (lead && gate?.join) car.bend = pick === gate.join.exit ? gate.join.curve : gate.join.merge;
    else
      car.bend = lead
        ? (gate?.turnaround ??
          turnCurve(lanePoint({ ...car, s: entry }), lanePoint({ ...pick, s: turnLength })))
        : null;
    car.edge = pick.edge;
    car.forward = pick.forward;
    car.s = car.bend ? car.s - entry - (car.bend.before ?? 0) : 0;
  }

  update(dt, t, eye) {
    // Read a common snapshot so a leader updating first (or changing
    // edge) cannot change its follower's decision within the same frame.
    // A previously driven bus remains parked while the other is selected.
    const coaches = [];
    for (const bus of this.buses ?? []) {
      if (!bus.transmission || !this.cars.includes(bus)) continue;
      stepDoors(bus, dt);
      coaches.push({ pos: bus.body, heading: bus.heading, vehicleShape: bus.body, v: bus.v });
    }
    const cars = coaches.length ? this.cars.filter((c) => !c.transmission) : this.cars;
    const player = this.player?.mesh.visible ? this.player : null;
    const walker = player?.parked && this.walker;
    const fits = queueSnapshot(cars, this.gates, this.kernel.fits);
    this.kernel.advance(cars, this.gates, this.lights, t, dt, fits, player, coaches, walker);
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i],
        e = car.edge;
      const previousForward = car.forward,
        previousS = car.s,
        previousSpeed = car.v;
      this.kernel.apply(car, i);
      if (car.bus && car.doors) stepDoors(car, dt);
      const oldBend = car.bend;
      // While turning, s measures metres along the curve. Return to
      // graph station at the join, carrying all remaining distance.
      if (oldBend && car.s >= oldBend.length - (oldBend.before ?? 0)) {
        car.s -= oldBend.offset;
        car.bend = null;
      }
      let route;
      const lead = turnLead(car);
      if (!car.bend && car.s >= e.length - lead) {
        if (player || coaches.length)
          route = { edge: e, forward: car.forward, boarding: car.boarding, served: car.served };
        this.nextEdge(car, eye, fits);
      }
      if (route && car.heading === null) car.deflection = null;
      const next = e === car.edge ? advancePose(car, dt, lead, this.gates) : lanePose(car, dt);
      let turn = next.d;
      if (car.edge !== e && car.bend) {
        const { a, b } = car.bend;
        turn = Math.atan2(a.dx * b.dy - a.dy * b.dx, a.dx * b.dx + a.dy * b.dy);
      }
      deflect(car, next, dt, this.ground);
      if (player || coaches.length) {
        const respawn = Boolean(route && car.heading === null);
        const hit = player && trafficContact(car.body, next, player, respawn);
        if (
          hit ||
          coaches.some((coach) => trafficContact(car.body, next, coach, respawn)) ||
          (walker && trafficContact(car.body, next, walker, respawn))
        ) {
          if (hit && !respawn && !player.parked) {
            const active = player.controller;
            if (active?.impact) {
              active.v = active.impact.strike(hit, player.pos.x, player.pos.y, player.heading, active.v);
              player.v = active.v;
            } else player.v = impactSpeed(hit, player.heading, player.v);
            player.drive?.reset();
          }
          // Keep both logical and rendered positions on the last safe
          // sample. An occupied respawn can be retried next frame.
          if (route) Object.assign(car, route);
          car.s = previousS;
          next.x = car.body.x;
          next.y = car.body.y;
          next.heading = car.body.heading;
          next.d = 0;
          car.v = 0;
        }
      }
      const { x, y, d } = next;
      const spawn = car.heading == null || car.steering == null;
      car.heading = next.heading;
      car.distance = (car.distance ?? 0) + car.v * dt;
      if (car.body) Object.assign(car.body, { x, y, heading: next.heading });
      if (car.bus) {
        if (car.doors) car.braking = car.v < previousSpeed - 0.01 || car.v === 0;
        const dx = Math.cos(car.heading) * 3,
          dy = Math.sin(car.heading) * 3;
        const front = this.ground.heightAt(x + dx, y + dy),
          rear = this.ground.heightAt(x - dx, y - dy);
        car.mesh.userData.roll?.(car.distance);
        car.mesh.position.set(x, (front + rear) / 2 + 0.02, -y);
        car.mesh.rotation.set(0, car.heading, Math.atan2(front - rear, 6), 'YZX');
        continue;
      }
      const pose = wheelPose(this.ground, x, y, car.heading, car.fleet.axles);
      const steering = frontAngle(spawn ? 0 : car.steering, d, dt);
      car.fleet.setPose(
        car.slot,
        x,
        y,
        pose.z,
        car.heading,
        eye,
        pose.pitch,
        pose.roll,
        car.distance,
        steering
      );
      // BuceoFleet may roll back a contact inside setPose.
      car.steering = car.v === 0 ? 0 : steering;
      if (car.edge === e && car.s === previousS) car.bend = oldBend;
      const signal =
        car.edge !== e ? turn : car.forward !== previousForward && car.bend?.radius ? Math.PI : 0;
      driverLights(car, previousSpeed, signal, t, dt, spawn);
    }
    for (const f of this.fleets.values()) f.commit();
  }
}
