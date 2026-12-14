// Light traffic on the real street network, plus traffic lights that cars obey.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR_COLORS, CAR_MODELS, CarFleet } from './cars.js';
import { toThree } from './world.js';

// Temporary free-flow mode. Rendering and AI must agree on the same phase.
const FIXED_GREEN = true;
const CYCLE = 34; // seconds: axis 0 green 14, yellow 3, all red 0; axis 1 green 14, yellow 3
const SNAP = 3; // meters, node snapping for polyline endpoints
const STOP_GAP = 9; // meters before the node where cars wait at a red light

function phase(t, axis) {
  if (FIXED_GREEN) return 'green';
  const u = ((t % CYCLE) + CYCLE) % CYCLE;
  const local = axis === 0 ? u : (u + CYCLE / 2) % CYCLE;
  if (local < 14) return 'green';
  if (local < 17) return 'yellow';
  return 'red';
}

// ---------- traffic lights ----------

export class TrafficLights {
  constructor(lights, network = []) {
    this.items = lights.map(([x, y, z, heading, group, axis]) => ({ x, y, z, heading, group, axis, offset: (group * 7.3) % CYCLE }));
    const n = this.items.length;
    // On wide avenues the signal hangs from a mast arm over the lanes (Rambla, Rivera, Solano Lopez in the
    // Mapillary photos); elsewhere it sits on top of a 4.2 m post.
    const widthAt = (x, y) => {
      let best = 12, w = 0, two = true;
      for (const r of network) for (let i = 1; i < r.pts.length; i++) {
        const [ax, ay] = r.pts[i - 1], [bx, by] = r.pts[i];
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
        const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
        const d = Math.hypot(ax + u * dx - x, ay + u * dy - y) - r.width / 2;
        if (d < best) { best = d; w = r.width; two = r.two_way; }
      }
      return [w, two];
    };
    for (const l of this.items) {
      // the approach half of a two-way street, or a whole one-way carriageway (the divided Rambla)
      const [w, two] = widthAt(l.x, l.y);
      const lanes = two ? w * 0.5 : w;
      l.arm = lanes >= 6 ? Math.min(Math.max(lanes - 1.2, 3.0), 6.5) : 0;
      const left = [-Math.sin(l.heading), Math.cos(l.heading)];   // over the approach lanes
      l.hx = l.x + left[0] * l.arm; l.hy = l.y + left[1] * l.arm;
      l.hz = l.z + (l.arm ? 5.1 : 3.75);
    }
    const masts = this.items.filter((l) => l.arm);
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.6, metalness: 0.4 });
    this.poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.09, 1, 8).translate(0, 0.5, 0), dark, n);
    this.heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.95, 0.28), dark, n);
    this.arms = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.1, 0.1).translate(0.5, 0, 0), dark, Math.max(masts.length, 1));
    this.arms.count = masts.length;
    const lamp = new THREE.CircleGeometry(0.1, 12);
    this.lamps = ['red', 'yellow', 'green'].map((c, k) => {
      const mat = new THREE.MeshBasicMaterial({ toneMapped: false, fog: false });
      const m = new THREE.InstancedMesh(lamp.clone().translate(0, 0.3 - k * 0.3, 0.145), mat, n);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      return m;
    });
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    let a = 0;
    this.items.forEach((l, i) => {
      // local +Z (lamp face) must point along the signal heading
      const dir = new THREE.Vector3(-Math.cos(l.heading), 0, Math.sin(l.heading)); // face the approaching traffic
      q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      const poleH = l.arm ? 5.8 : 4.2;
      mtx.compose(toThree(l.x, l.y, l.z), q, new THREE.Vector3(1, poleH, 1));
      this.poles.setMatrixAt(i, mtx);
      mtx.compose(toThree(l.hx, l.hy, l.hz), q, one);
      this.heads.setMatrixAt(i, mtx);
      for (const m of this.lamps) m.setMatrixAt(i, mtx);
      if (l.arm) {
        const ang = Math.atan2(l.hy - l.y, l.hx - l.x);
        const qa = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang);
        mtx.compose(toThree(l.x, l.y, l.z + 5.7), qa, new THREE.Vector3(l.arm + 0.1, 1, 1));
        this.arms.setMatrixAt(a++, mtx);
      }
    });
    this.poles.castShadow = this.heads.castShadow = this.arms.castShadow = true;
    this.meshes = [this.poles, this.heads, this.arms, ...this.lamps];
    this.colors = { red: new THREE.Color(1, 0.12, 0.08), yellow: new THREE.Color(1, 0.7, 0.05), green: new THREE.Color(0x00ff62), off: new THREE.Color(0x141918) };
    this.groups = new Map();
    for (const l of this.items) {
      if (!this.groups.has(l.group)) this.groups.set(l.group, { x: 0, y: 0, n: 0, offset: l.offset });
      const g = this.groups.get(l.group);
      g.x += l.x; g.y += l.y; g.n++;
    }
    for (const g of this.groups.values()) { g.x /= g.n; g.y /= g.n; }
    this.update(0);
    console.info('[traffic] lights', n, 'intersections', this.groups.size);
  }

  update(t) {
    if (FIXED_GREEN && this.initialized) return;
    this.initialized = true;
    this.items.forEach((l, i) => {
      const p = phase(t + l.offset, l.axis);
      this.lamps.forEach((m, k) => m.setColorAt(i, (['red', 'yellow', 'green'][k] === p) ? this.colors[p] : this.colors.off));
    });
    for (const m of this.lamps) m.instanceColor.needsUpdate = true;
  }

  // State seen by a car arriving at (x, y) heading along dir (unit vector), or null if no light there.
  stateAt(x, y, dir, t) {
    for (const g of this.groups.values()) {
      if (Math.hypot(g.x - x, g.y - y) > 14) continue;
      const axis = Math.abs(dir[0]) >= Math.abs(dir[1]) ? 0 : 1;
      return phase(t + g.offset, axis);
    }
    return null;
  }
}

// ---------- street graph ----------

function buildGraph(network) {
  const nodes = new Map(), edges = [];
  const key = (p) => `${Math.round(p[0] / SNAP)},${Math.round(p[1] / SNAP)}`;
  const node = (p) => {
    const k = key(p);
    if (!nodes.has(k)) nodes.set(k, { id: k, x: p[0], y: p[1], out: [] });
    return nodes.get(k);
  };
  for (const r of network) {
    if (!r.two_way && !r.major) continue; // unknown direction on one-way local streets: skip them
    const pts = r.pts;
    const lengths = [0];
    for (let i = 1; i < pts.length; i++) lengths.push(lengths[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const a = node(pts[0]), b = node(pts[pts.length - 1]);
    const lane = r.lane != null ? r.lane : r.median > 0.5 ? r.median / 2 + r.width / 2 : (r.two_way ? Math.min(r.width / 4, 2.2) : 0);
    const speed = r.major ? 11 : 7.5;
    const e = { pts, lengths, length: lengths[lengths.length - 1], a, b, lane, speed, two_way: r.two_way };
    edges.push(e);
    a.out.push({ edge: e, forward: true });
    if (r.two_way || r.median > 0.5) b.out.push({ edge: e, forward: false });
  }
  return { nodes: [...nodes.values()], edges };
}

function pointAt(edge, s, forward) {
  const d = forward ? s : edge.length - s;
  const L = edge.lengths, P = edge.pts;
  let i = 1;
  while (i < L.length - 1 && L[i] < d) i++;
  const t = (d - L[i - 1]) / Math.max(L[i] - L[i - 1], 1e-6);
  const p0 = P[i - 1], p1 = P[i];
  let dx = p1[0] - p0[0], dy = p1[1] - p0[1];
  const len = Math.hypot(dx, dy) || 1;
  dx /= len; dy /= len;
  if (!forward) { dx = -dx; dy = -dy; }
  return { x: p0[0] + (p1[0] - p0[0]) * t, y: p0[1] + (p1[1] - p0[1]) * t, z: p0[2] + (p1[2] - p0[2]) * t, dx, dy };
}

// ---------- moving cars ----------

export class Traffic {
  constructor(network, models, lights, count, ground) {
    this.graph = buildGraph(network);
    this.lights = lights;
    this.ground = ground;
    let seed = 99;
    this.rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const usable = this.graph.edges.filter((e) => e.length > 25);
    const names = CAR_MODELS.filter((n) => models[n]);
    this.cars = [];
    for (let i = 0; i < Math.min(count, usable.length); i++) {
      const edge = usable[Math.floor(this.rnd() * usable.length)];
      const forward = edge.two_way ? this.rnd() < 0.5 : true;
      this.cars.push({ edge, forward, s: this.rnd() * edge.length * 0.8, v: edge.speed, model: names[i % names.length], heading: 0 });
    }
    this.fleets = new Map();
    for (const name of names) {
      const mine = this.cars.filter((c) => c.model === name);
      if (!mine.length) continue;
      const fleet = new CarFleet(models[name], mine.length, { colors: mine.map((_, k) => CAR_COLORS[(k * 3 + name.length) % CAR_COLORS.length]) });
      mine.forEach((c, k) => { c.fleet = fleet; c.slot = k; });
      this.fleets.set(name, fleet);
    }
    this.meshes = [...this.fleets.values()].flatMap((f) => f.meshes);
    console.info('[traffic] graph nodes', this.graph.nodes.length, 'edges', this.graph.edges.length, 'cars', this.cars.length);
  }

  nextEdge(car) {
    const end = car.forward ? car.edge.b : car.edge.a;
    const options = end.out.filter((o) => o.edge !== car.edge);
    const pick = options.length ? options[Math.floor(this.rnd() * options.length)] : { edge: car.edge, forward: !car.forward };
    car.edge = pick.edge; car.forward = pick.forward; car.s = 0;
  }

  update(dt, t) {
    for (const car of this.cars) {
      const e = car.edge;
      const remaining = e.length - car.s;
      let target = e.speed;
      // traffic light at the end of this edge
      if (this.lights && remaining < 30) {
        const end = car.forward ? e.b : e.a;
        const p = pointAt(e, Math.max(e.length - 1, 0), car.forward);
        const state = this.lights.stateAt(end.x, end.y, [p.dx, p.dy], t);
        if ((state === 'red' || (state === 'yellow' && remaining > 14)) && remaining > STOP_GAP - 1) {
          target = Math.min(target, Math.max(0, (remaining - STOP_GAP) * 0.8));
        }
      }
      // keep distance from the car ahead on the same edge and direction
      for (const o of this.cars) {
        if (o === car || o.edge !== e || o.forward !== car.forward) continue;
        const gap = o.s - car.s;
        if (gap > 0 && gap < 14) target = Math.min(target, Math.max(0, (gap - 7) * 0.9));
      }
      car.v += THREE.MathUtils.clamp(target - car.v, -6 * dt, 2.5 * dt);
      car.s += car.v * dt;
      if (car.s >= e.length) this.nextEdge(car);
      const p = pointAt(car.edge, Math.min(car.s, car.edge.length), car.forward);
      const ox = p.dy * car.edge.lane, oy = -p.dx * car.edge.lane; // keep right
      const want = Math.atan2(p.dy, p.dx);
      let d = want - car.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      car.heading += d * Math.min(1, dt * 6);
      const x = p.x + ox, y = p.y + oy;
      car.fleet.setPose(car.slot, x, y, this.ground.heightAt(x, y) + 0.02, car.heading);
    }
    for (const f of this.fleets.values()) f.commit();
  }
}
