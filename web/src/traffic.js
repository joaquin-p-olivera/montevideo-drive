import { createLeaderFinder } from './traffic-kernel.mjs';
import { findLeaders, followingLimit } from './following.mjs';
import { vehicleBody, playerAhead, impactSpeed, trafficContact } from './vehicle-contact.mjs';
import { wheelPose } from './wheel-contact.js';
import { urbanBus } from './urban-bus.js';
// Light traffic on the real street network, plus traffic lights that cars obey.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR_COLORS, CAR_MODELS, MovingFleet } from './cars.js';
import { streetRules, allowsTravel } from './street-rules.js';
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

// One indexed assembly per head. The open bottom of each hood keeps
// the lens visible from below, including from a car at the stop line.
function signalHead() {
  const parts = [new THREE.BoxGeometry(.32, .94, .26)];
  for (const y of [-.3, 0, .3]) {
    parts.push(new THREE.RingGeometry(.10, .133, 20).translate(0,y,.14),
      new THREE.CylinderGeometry(.129,.129,.16,12,1,true,Math.PI/2,Math.PI)
        .rotateX(Math.PI/2).translate(0,y,.21));
  }
  return mergeGeometries(parts);
}

function mastArm() {
  // Unit span, scaled along X. Hanger meets the top of the head at -0.13 m.
  const brace = new THREE.BufferGeometry();
  brace.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0, .13,0,0, 0,-.53,0],3));
  brace.setIndex([0,1,2]);
  brace.computeVertexNormals();
  brace.setAttribute('uv', new THREE.Float32BufferAttribute([0,0,1,0,0,1],2));
  return mergeGeometries([
    new THREE.CylinderGeometry(.055,.055,1,10).rotateZ(Math.PI/2).translate(.5,0,0),
    new THREE.BoxGeometry(.02,.18,.105).translate(1,-.08,0), brace,
  ]);
}

// Intersect a transverse line through the post with the same asphalt and
// concrete triangles used for rendering. The street graph alone misses
// medians and changes in width near corners. Run once at scene creation.
function roadSection(a, x, y, dx, dy) {
  const p = a.road_pos, spans = [];
  for (const idx of [a.road_idx, a.road_concrete_idx]) {
    if (!idx) continue;
    for (let i=0; i<idx.length; i+=3) {
      const u=3*idx[i], v=3*idx[i+1], w=3*idx[i+2];
      if (Math.min(p[u],p[v],p[w]) > x+25 || Math.max(p[u],p[v],p[w]) < x-25 ||
          Math.min(p[u+1],p[v+1],p[w+1]) > y+25 || Math.max(p[u+1],p[v+1],p[w+1]) < y-25) continue;
      const cuts = [];
      for (let k=0; k<3; k++) {
        const j=3*idx[i+k], b=3*idx[i+(k+1)%3];
        const ax=p[j]-x, ay=p[j+1]-y, bx=p[b]-x, by=p[b+1]-y;
        const h=ax*dy-ay*dx, f=bx*dy-by*dx;
        if ((h>0) === (f>0)) continue;
        const t=h/(h-f);
        cuts.push((ax+t*(bx-ax))*dx+(ay+t*(by-ay))*dy);
      }
      if (cuts.length===2) spans.push(cuts.sort((a,b)=>a-b));
    }
  }
  const merged = [];
  for (const [lo,hi] of spans.sort((a,b)=>a[0]-b[0])) {
    const last=merged.at(-1);
    if (last && lo <= last[1]+.02) last[1]=Math.max(last[1],hi);
    else merged.push([lo,hi]);
  }
  return merged;
}

function placeSignal(l, arrays, ground) {
  // The lenses face approaching drivers. Their right in east/north
  // coordinates is (-sin, cos), so the arm always points the other way.
  const dx = Math.sin(l.heading), dy = -Math.cos(l.heading);
  const spans = roadSection(arrays,l.x,l.y,dx,dy);
  const span = spans.filter(([lo,hi]) => hi>0 && hi-lo>2 && lo<4)
    .sort(([a],[b]) => Math.abs(a) - Math.abs(b))[0];
  let reach = 0;
  if (span) {
    const [lo,hi] = span;
    const shift = lo - .9;
    l.x += dx*shift;
    l.y += dy*shift;
    l.z = ground.heightAt(l.x,l.y);
    reach = Math.min(6.5,.9+(hi-lo)*.25);
  }
  l.arm = reach;
  l.hx = l.x + dx*reach;
  l.hy = l.y + dy*reach;
  l.hz = l.z + (l.arm ? 5.1 : 3.75);
}

export class TrafficLights {
  constructor(lights, arrays, ground) {
    this.items = lights.map(([x, y, z, heading, group, axis]) => ({ x, y, z, heading, group, axis, offset: (group * 7.3) % CYCLE }));
    const n = this.items.length;
    for (const l of this.items) placeSignal(l, arrays, ground);
    const masts = this.items.filter((l) => l.arm);
    // Rivera / Solano, March 2025. A second face on the same post
    // remains visible to cars stopped under the overhead arm.
    const repeaters = this.items.filter(l=>l.group===34);
    const faces = n + repeaters.length;
    const dark = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0x2b2f33, roughness: 0.6, metalness: 0.4 });
    this.poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.09, 1, 8).translate(0, 0.5, 0), dark, n);
    this.poles.name='signal-poles';
    this.heads = new THREE.InstancedMesh(signalHead(), dark.clone(), faces);
    this.arms = new THREE.InstancedMesh(mastArm(), dark, Math.max(masts.length, 1));
    this.heads.material.color.set(0xffffff);
    this.arms.count = masts.length;
    const lamp = new THREE.CircleGeometry(0.1, 12);
    this.lamps = ['red', 'yellow', 'green'].map((c, k) => {
      const mat = new THREE.MeshBasicMaterial({ toneMapped: false, fog: false });
      const m = new THREE.InstancedMesh(lamp.clone().translate(0, 0.3 - k * 0.3, 0.145), mat, faces);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(faces * 3), 3);
      return m;
    });
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    let a = 0, nextFace = n;
    this.items.forEach((l, i) => {
      // local +Z (lamp face) must point along the signal heading
      const dir = new THREE.Vector3(Math.cos(l.heading), 0, -Math.sin(l.heading)); // face the approaching traffic
      q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      const poleH = l.arm ? 5.8 : 4.2;
      mtx.compose(toThree(l.x, l.y, l.z), q, new THREE.Vector3(1, poleH, 1));
      this.poles.setMatrixAt(i, mtx);
      mtx.compose(toThree(l.hx, l.hy, l.hz), q, one);
      this.heads.setMatrixAt(i, mtx);
      // Ochre casings on the Rambla (Mapillary 1564504251822543, 1997817994231226)
      // and at Rivera / Solano (March 2025 street reference).
      const ochre = l.group === 86 || l.group === 90 || l.group === 34;
      this.heads.setColorAt(i, new THREE.Color(ochre ? 0xd69743 : 0x343638));
      for (const m of this.lamps) m.setMatrixAt(i, mtx);
      if (l.group===34) {
        l.repeater = nextFace++;
        const pos = toThree(l.x,l.y,l.z+3.05).addScaledVector(dir,.23);
        mtx.compose(pos,q,one);
        this.heads.setMatrixAt(l.repeater,mtx);
        this.heads.setColorAt(l.repeater,new THREE.Color(0xd69743));
        for (const m of this.lamps) m.setMatrixAt(l.repeater,mtx);
      }
      if (l.arm) {
        const ang = Math.atan2(l.hy - l.y, l.hx - l.x);
        const qa = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang);
        mtx.compose(toThree(l.x, l.y, l.z + 5.7), qa, new THREE.Vector3(l.arm, 1, 1));
        this.arms.setMatrixAt(a++, mtx);
      }
    });
    this.poles.castShadow = this.heads.castShadow = this.arms.castShadow = true;
    this.meshes = [this.poles, this.heads, this.arms, ...this.lamps];
    // Green lower pole sleeves visible in the March 2025 Rivera references.
    if (repeaters.length) {
      const sleeves = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(.091,.098,2.45,10).translate(0,1.225,0),
        new THREE.MeshStandardMaterial({color:0x33713a,roughness:.64}),repeaters.length);
      repeaters.forEach((l,i)=>sleeves.setMatrixAt(i,mtx.makeTranslation(l.x,l.z,-l.y)));
      sleeves.receiveShadow=true;
      this.meshes.push(sleeves);
    }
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
      this.lamps.forEach((m, k) => {
        const color = ['red','yellow','green'][k] === p ? this.colors[p] : this.colors.off;
        m.setColorAt(i,color);
        if (l.repeater !== undefined) m.setColorAt(l.repeater,color);
      });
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

export function buildGraph(network) {
  const nodes = new Map(), edges = [];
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
    for (let i = 1; i < pts.length; i++) lengths.push(lengths[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const a = node(pts[0]), b = node(pts[pts.length - 1]);
    const both = rules.direction==='both';
    const lane = both && !r.lane ? Math.min(r.width/4,2.2) :
      (r.lane ?? (r.median > .5 ? r.median/2+r.width/2 : r.two_way ? Math.min(r.width/4,2.2) : 0));
    const speed = r.major ? 11 : 7.5;
    const e = { rules, pts, lengths, length: lengths[lengths.length - 1], a, b, lane, speed };
    edges.push(e);
    if (allowsTravel(rules,true) ?? true) a.out.push({ edge: e, forward: true });
    if (allowsTravel(rules,false) ?? (r.two_way || r.median > .5)) b.out.push({ edge: e, forward: false });
  }
  // A one-way exit at the map boundary cannot be used as a U-turn.
  // Remove paths leading to such sinks before choosing initial routes.
  let changed;
  do {
    changed=false;
    for (const node of nodes.values()) {
      const n=node.out.length;
      node.out=node.out.filter(({edge,forward})=>(forward ? edge.b : edge.a).out.length);
      if (node.out.length<n) changed=true;
    }
  } while (changed);
  const routes=[...nodes.values()].flatMap(node=>node.out);
  return { nodes: [...nodes.values()], edges, routes };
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

// A pilot service on the contiguous, verified two-way section of Rivera.
// Follow the original polyline, including its grade. Project the municipal
// boarding point onto the approach and align the forward door with it.
export function riveraService(graph,stops){
  const stop=stops.find(([x,y])=>Math.hypot(x-147.58,y-353.43)<.25);
  if(!stop) return null;
  const legs=graph.routes.filter(({edge,forward})=>edge.rules.name==='AV GRAL RIVERA' &&
    edge.rules.direction==='both' && (forward ? edge.a.x>edge.b.x : edge.b.x>edge.a.x));
  const start=leg=>leg.forward?leg.edge.a:leg.edge.b;
  const end=leg=>leg.forward?leg.edge.b:leg.edge.a;
  let best=12, approach;
  for(const leg of legs) for(let s=6;s<leg.edge.length-6;s+=.25){
    const p=pointAt(leg.edge,s,leg.forward);
    const d=Math.hypot(stop[0]-p.x,stop[1]-p.y);
    if(d<best && (stop[0]-p.x)*p.dy-(stop[1]-p.y)*p.dx>0){
      best=d;
      approach={...leg,boarding:s-5};
    }
  }
  if(!approach) return null;
  const path=[approach];
  let next;
  while((next=legs.find(l=>start(l)===end(path.at(-1))))) path.push(next);
  while((next=legs.find(l=>end(l)===start(path[0])))) path.unshift(next);
  return {path,approach};
}

// ---------- moving cars ----------

function lanePose(car, dt) {
  const p = pointAt(car.edge, Math.min(car.s, car.edge.length), car.forward);
  const pullIn=car.bus && car.boarding!==undefined ?
    1-THREE.MathUtils.smoothstep(Math.abs(car.s-car.boarding),1,13) : 0;
  const offset=car.bus ? 1.62+2.06*pullIn : car.edge.lane;
  // A raw segment normal jumps at every polyline vertex. Use a centred
  // tangent for both lane offset and steering. Keep the bus stop path exact.
  if (!car.bus && car.edge.pts.length > 2) {
    const back = pointAt(car.edge, Math.max(car.s - 2, 0), car.forward);
    const front = pointAt(car.edge, Math.min(car.s + 2, car.edge.length), car.forward);
    const dx = front.x - back.x, dy = front.y - back.y;
    const len = Math.hypot(dx, dy);
    if (len > 0.01) { p.dx = dx / len; p.dy = dy / len; }
  }
  const ox=p.dy*offset, oy=-p.dx*offset; // keep right
  // Steer along the tangent of the lateral pull-in, including the
  // opposite steering input on departure from the stop.
  let want = Math.atan2(p.dy, p.dx);
  if(car.bus && car.boarding!==undefined){
    const u=THREE.MathUtils.clamp((Math.abs(car.s-car.boarding)-1)/12,0,1);
    want+=Math.atan(2.06*6*u*(1-u)/12)*Math.sign(car.s-car.boarding);
  }
  const previous = car.heading ?? want;
  let d = want - previous;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return { x: p.x + ox, y: p.y + oy, heading: previous + d * Math.min(1, dt * 6), d };
}

export class Traffic {
  constructor(network, models, lights, count, ground, stops=[], buses=count>0) {
    this.graph = buildGraph(network);
    this.lights = lights;
    this.ground = ground;
    let seed = 99;
    this.rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const usable = this.graph.routes.filter(({edge}) => edge.length > 25);
    const names = CAR_MODELS.filter((n) => models[n]);
    this.cars = [];
    for (let i = 0; i < Math.min(count, usable.length); i++) {
      const {edge,forward} = usable[Math.floor(this.rnd() * usable.length)];
      this.cars.push({ edge, forward, s: this.rnd() * edge.length * 0.8, v: edge.speed, model: names[i % names.length], heading: null });
    }
    this.fleets = new Map();
    for (const name of names) {
      const mine = this.cars.filter((c) => c.model === name);
      if (!mine.length) continue;
      const fleet = new MovingFleet(models[name],mine.map((_,k)=>CAR_COLORS[(k*3+name.length)%CAR_COLORS.length]));
      mine.forEach((c, k) => { c.fleet = fleet; c.slot = k; });
      this.fleets.set(name, fleet);
    }
    this.meshes = [...this.fleets.values()].flatMap((f) => f.meshes);
    const service=buses && models.sedan?.glass && riveraService(this.graph,stops);
    if(service) {
      const {path,approach}=service;
      const mesh=urbanBus();
      const bus={...approach,path,mesh,bus:true,s:approach.boarding,v:0,heading:null,wait:6,served:true};
      this.meshes.push(mesh);
      this.cars.push(bus);
    }
    this.resolveLeaders = createLeaderFinder(findLeaders);
    this.leaders = new Int32Array(this.cars.length);
    this.positions = new Float64Array(this.cars.length);
    this.speeds = new Float64Array(this.cars.length);
    console.info('[traffic] graph nodes', this.graph.nodes.length, 'edges', this.graph.edges.length, 'cars', this.cars.length);
  }

  attachPlayer(player, parked = []) {
    this.player = player;
    player.vehicleShape = vehicleBody(0, 0, 0, player.vehicle ?? 'sedan');
    player.vehicles = [...parked];
    for (const car of this.cars) {
      const { x, y, heading } = lanePose(car, 0);
      car.body = vehicleBody(x, y, heading, car.bus ? 'bus' : car.model, car);
      player.vehicles.push(car.body);
    }
  }

  nextEdge(car) {
    if(car.bus){
      const i=car.path.findIndex(l=>l.edge===car.edge);
      const next=car.path[(i+1)%car.path.length];
      Object.assign(car,next,{s:car.s-car.edge.length,boarding:next.boarding,served:false});
      if(i===car.path.length-1) car.heading=null;
      return;
    }
    const end = car.forward ? car.edge.b : car.edge.a;
    const options = end.out.filter((o) => o.edge !== car.edge);
    const pick = options.length ? options[Math.floor(this.rnd() * options.length)] : end.out[0];
    car.edge = pick.edge; car.forward = pick.forward; car.s = 0;
  }

  update(dt, t, eye) {
    // Read a common snapshot so a leader updating first (or changing
    // edge) cannot change its follower's decision within the same frame.
    const leaders = this.resolveLeaders(this.cars, this.leaders);
    for (let i = 0; i < this.cars.length; i++) {
      this.positions[i] = this.cars[i].s;
      this.speeds[i] = this.cars[i].v;
    }
    let index = 0;
    const player = this.player?.mesh.visible ? this.player : null;
    for (const car of this.cars) {
      const e = car.edge;
      const remaining = e.length - car.s;
      let target = e.speed;
      if(car.bus){
        if(!car.served && car.boarding!==undefined) {
          const left=car.boarding-car.s;
          target=Math.min(target,Math.sqrt(Math.max(0,3*left)));
          if(left<.12){ car.wait=6; car.served=true; car.v=0; }
        }
        if(car.wait>0){ car.wait-=dt; target=0; }
      }
      // traffic light at the end of this edge
      if (this.lights && remaining < 30) {
        const end = car.forward ? e.b : e.a;
        const p = pointAt(e, Math.max(e.length - 1, 0), car.forward);
        const state = this.lights.stateAt(end.x, end.y, [p.dx, p.dy], t);
        if ((state === 'red' || (state === 'yellow' && remaining > 14)) && remaining > STOP_GAP - 1) {
          target = Math.min(target, Math.max(0, (remaining - STOP_GAP) * 0.8));
        }
      }
      const leader = leaders[index++];
      let clearance = Infinity;
      if (leader >= 0) {
        const other = this.cars[leader];
        const half = car.body?.half ?? (car.bus ? 6 : 2.4);
        const otherHalf = other.body?.half ?? (other.bus ? 6 : 2.4);
        clearance = this.positions[leader] - car.s - half - otherHalf;
        target = Math.min(target, followingLimit(clearance, this.speeds[leader]));
      }
      const ahead = player && playerAhead(car.body, player);
      if (ahead) target = Math.min(target, followingLimit(ahead.gap, ahead.speed));
      car.v += THREE.MathUtils.clamp(target - car.v, -6 * dt, 2.5 * dt);
      // Last resort for a short cut-in: never step through an NPC bumper.
      // The player still uses the existing swept contact and impulse solver.
      if (dt > 0) car.v = Math.min(car.v, Math.max(0, clearance - 0.1) / dt);
      const previousS = car.s;
      car.s += car.v * dt;
      let route;
      if (car.s >= e.length) {
        if (player) route = { edge: e, forward: car.forward, boarding: car.boarding, served: car.served };
        this.nextEdge(car);
      }
      const next = lanePose(car, dt);
      if (player) {
        const respawn = Boolean(route && car.bus && car.heading === null);
        const hit = trafficContact(car.body, next, player, respawn);
        if (hit) {
          if (!respawn) {
            player.v = impactSpeed(hit, player.heading, player.v);
            player.drive?.reset();
          }
          // Keep both logical and rendered positions on the last safe
          // sample. An occupied bus respawn can be retried next frame.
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
      car.heading = next.heading;
      car.distance = (car.distance ?? 0) + car.v * dt;
      if (car.body) Object.assign(car.body, { x, y, heading: next.heading });
      if(car.bus) {
        const dx=Math.cos(car.heading)*3, dy=Math.sin(car.heading)*3;
        const front=this.ground.heightAt(x+dx,y+dy), rear=this.ground.heightAt(x-dx,y-dy);
        car.mesh.position.set(x,(front+rear)/2+.02,-y);
        car.mesh.rotation.set(0,car.heading,Math.atan2(front-rear,6),'YZX');
        continue;
      }
      const pose=wheelPose(this.ground,x,y,car.heading,car.fleet.axles);
      const steering=THREE.MathUtils.clamp(d,-.39,.39);
      car.fleet.setPose(car.slot,x,y,pose.z,car.heading,eye,pose.pitch,pose.roll,car.distance,steering);
    }
    for (const f of this.fleets.values()) f.commit();
  }
}
