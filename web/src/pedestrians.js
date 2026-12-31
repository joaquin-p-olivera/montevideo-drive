import { evade } from './pedestrian-evasion.mjs';
import { walkSegment, outsideWindow } from './walk-distance.mjs';
import {
  seedSidewalk,
  sidewalkStep,
  socialTurn,
  pivotSeconds,
  pivotOffset,
  sidewalkDistance,
} from './sidewalk-behavior.mjs';
import { walkPhase } from './walk-cycle.mjs';
import * as Geo from './geometry/index.js';
// Pedestrians walking the sidewalks: low-poly instanced figures with swinging legs and arms.
import { crossingPaths, SidewalkIndex, sidewalkSeconds, vehicleAhead } from './pedestrian-crossings.mjs';

const SHIRTS = [0x2b4c7e, 0xb33a3a, 0xe8e4da, 0x3d6b4f, 0x222222, 0xd6a03a, 0x7a4f8a, 0x8fa3b8, 0xc76b8e];
const PANTS = [0x2c3e5c, 0x1e1e1e, 0x5a5048, 0x3b4a5a, 0x8a7d6b];
const SKIN = [0xe8c4a8, 0xd2a07e, 0xa8714f, 0x6e4a33, 0xf1d3bd];
const HAIR = [0x1b1410, 0x3a2516, 0x5c3b22, 0x8a6a45, 0x2a2a2a, 0xb9b2a8, 0x0e0e0e];
const SHOES = [0x111111, 0xeeeeee, 0x3b2a1e, 0x2d3a55];
const HIP = 0.92;
const THIGH = 0.44,
  SHIN = 0.44,
  SLEEVE = 0.3;

function oval(x, y, z, rx, ry, rz) {
  return Geo.globe(1, 8, 6).scale(rx, ry, rz).translate(x, y, z);
}

// torso: a lathe with shoulders wider than the waist, flattened front-to-back
function torsoGeometry() {
  const prof = [
    [0.0, 0],
    [0.17, 0.0],
    [0.17, 0.028],
    [0.162, 0.035],
    [0.165, 0.12],
    [0.15, 0.28],
    [0.165, 0.42],
    [0.195, 0.52],
    [0.185, 0.58],
    [0.08, 0.63],
    [0.08, 0.65],
    [0.0, 0.65],
  ];
  const g = Geo.lathe(
    prof.map(([r, y]) => new Geo.UV(r, y)),
    14
  );
  return g.scale(0.62, 1, 1).translate(0, HIP - 0.02, 0);
}

// These rigid pieces share one pose. A part ID selects the original tint
// and roughness, leaving depth, shadow and ambient occlusion passes alone.
function upperBody(torso, head, hair, count) {
  const pieces = [torso, head, hair];
  pieces.forEach((g, i) => {
    const part = new Uint8Array(g.attributes.position.count).fill(i);
    g.setAttribute('bodyPart', new Geo.Attribute(part, 1));
  });
  const geometry = Geo.combine(pieces);
  for (const name of ['skinTint', 'hairTint']) {
    geometry.setAttribute(name, new Geo.InstanceData(new Float32Array(3 * count), 3));
  }
  const material = new Geo.Finish({ roughness: 0.85 });

  const body = new Geo.Batch(geometry, material, count);
  // Keep USE_INSTANCING_COLOR defined even for ?people=0 (no setColorAt).
  body.instanceColor = new Geo.InstanceData(new Float32Array(3 * count), 3);
  return body;
}

function cumulative(pts) {
  const out = [0];
  for (let i = 1; i < pts.length; i++)
    out.push(out[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return out;
}

function sample(path, s, i) {
  const L = path.lengths,
    P = path.pts;
  const t = (s - L[i - 1]) / Math.max(L[i] - L[i - 1], 1e-6);
  const a = P[i - 1],
    b = P[i];
  return {
    x: a[0] + (b[0] - a[0]) * t,
    y: a[1] + (b[1] - a[1]) * t,
    z: a[2] + (b[2] - a[2]) * t,
    // Face the crossing at the curb, including for the short vehicle sweep.
    h:
      path.dir && s === L[path.start]
        ? Math.atan2(path.dir[1], path.dir[0])
        : Math.atan2(b[1] - a[1], b[0] - a[0]),
  };
}

function advanceWalker(p, dt, t, traffic, index, companion, people, horn, waiting) {
  if (!dt && p.walkSpeed !== undefined) return p.walkSpeed > 0;
  const path = p.path,
    len = path.lengths.at(-1);
  const q = traffic && sample(path, p.s, walkSegment(p));
  if (dt > 0 && q && evade(p, dt, q, traffic, index, companion, people, horn)) {
    if (p.pivot) {
      p.pivot = 0;
      if (p.escape) p.pause = 0;
    }
    if (p.social) {
      p.social = 0;
      p.pause = p.escape ? 0 : 0.35;
    }
    return true;
  }
  if (p.social && !companion) p.pause = p.social = 0;
  if (p.pause > 0) {
    p.pause -= dt;
    if (p.pivot) p.pivot = Math.max(0, p.pivot - dt);
    if (p.pause <= 0) p.social = 0;
    return false;
  }
  if (!companion && waiting) return false;
  if (p.pace && !path.dir && !sidewalkStep(p, len, companion)) return false;
  const step = p.dir * p.speed;
  const smooth = p.walkSpeed !== undefined && !path.dir;
  const next = p.s + (smooth ? p.dir * sidewalkDistance(p, len, dt) : step * dt);
  // Test the light only before entering. A late change never strands a
  // pedestrian in the carriageway. Check both approaches from the curb.
  if (path.dir) {
    const gate = path.lengths[p.dir > 0 ? path.start : path.end];
    if ((p.s - gate) * p.dir <= 0 && (next - gate) * p.dir > 0) {
      const duration = path.length / p.speed;
      const [x, y] = path.pts[p.dir > 0 ? path.start : path.end];
      if (
        !traffic.lights.canCross(path.x, path.y, path.dir, t, duration + 0.3) ||
        vehicleAhead(traffic, x, y, path.dir[0] * step, path.dir[1] * step, duration)
      ) {
        p.s = gate;
        return false;
      }
    }
  }
  if (traffic) {
    const c = Math.cos(q.h),
      s = Math.sin(q.h);
    if (vehicleAhead(traffic, q.x - s * p.side, q.y + c * p.side, step * c, step * s, sidewalkSeconds, index))
      return false;
    if (
      companion &&
      vehicleAhead(
        traffic,
        q.x - s * companion.side,
        q.y + c * companion.side,
        step * c,
        step * s,
        sidewalkSeconds,
        index
      )
    )
      return false;
  }
  p.s = next;
  if (p.s < 0 || p.s > len || (smooth && dt > 0 && (p.s === 0 || p.s === len))) {
    p.dir *= -1;
    p.s = Geo.scalar.clamp(p.s, 0, len);
    if (smooth) {
      p.walkSpeed = 0;
      p.pivot = p.pause = pivotSeconds;
    } else if (!p.pace && Math.random() < 0.3) p.pause = 1 + Math.random() * 3;
  }
  return true;
}

export class Pedestrians {
  constructor(walkways, count, traffic, signals = [], arrays) {
    this.traffic = traffic;
    this._sidewalk = new SidewalkIndex();
    this.paths = walkways
      .map((pts) => ({ pts, lengths: cumulative(pts) }))
      .filter((p) => p.lengths[p.lengths.length - 1] > 10);
    let seed = 7;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const total = this.paths.reduce((a, p) => a + p.lengths[p.lengths.length - 1], 0);
    this.people = [];
    for (let i = 0; i < count && this.paths.length; i++) {
      let r = rnd() * total,
        path = this.paths[0];
      for (const p of this.paths) {
        r -= p.lengths[p.lengths.length - 1];
        if (r <= 0) {
          path = p;
          break;
        }
      }
      const len = path.lengths[path.lengths.length - 1];
      this.people.push({
        path,
        s: rnd() * len,
        dir: rnd() < 0.5 ? 1 : -1,
        speed: 1.0 + rnd() * 0.6,
        side: (rnd() - 0.5) * 1.2,
        scale: 0.9 + rnd() * 0.2,
        phase: rnd() * 6.28,
        travel: 0,
        reverseTravel: 0,
        run: 0,
        escape: null,
        facingOffset: 0,
        segment: 1,
        pause: 0,
      });
    }
    const n = this.people.length;
    if (n && traffic && signals.length) {
      const crossings = crossingPaths(signals, traffic.ground, arrays);
      // Babylon renders a prefix of the seeded pool for each population.
      // Keep crossings in the smallest profile without reassigning the
      // landmark pedestrian at index zero or consuming any additional slots.
      const first = Math.min(8, Math.max(0, n - crossings.length));
      crossings.slice(0, n).forEach((path, i) => {
        path.lengths = cumulative(path.pts);
        Object.assign(this.people[first + i], { path, dir: 1, s: i % 2 ? 0 : 5, side: 0, speed: 1.65 });
        traffic.watchCrossing?.(this.people[first + i], this);
      });
    }
    seedSidewalk(this.people);
    // torso + arms are separate so arms can swing; legs pivot at the hip
    const torso = torsoGeometry();
    const head = Geo.combine([
      Geo.globe(0.105, 14, 10)
        .scale(0.95, 1.15, 0.9)
        .translate(0.01, HIP + 0.78, 0),
      Geo.cylinder(0.05, 0.055, 0.1, 8).translate(0, HIP + 0.65, 0),
      oval(0.106, HIP + 0.766, 0, 0.021, 0.024, 0.016),
      ...[-1, 1].map((side) => oval(0.002, HIP + 0.77, side * 0.092, 0.019, 0.03, 0.011)),
    ]);
    const hair = Geo.globe(0.112, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)
      .scale(1.0, 1.1, 0.95)
      .rotateZ(0.35)
      .translate(-0.01, HIP + 0.8, 0);
    const thigh = Geo.capsule(0.075, THIGH - 0.1, 3, 8).translate(0, -THIGH / 2, 0);
    const shin = Geo.capsule(0.061, SHIN - 0.09, 3, 8).translate(0, -SHIN / 2, 0);
    const shoe = Geo.combine([
      Geo.box(0.244, 0.026, 0.104).translate(0.044, -0.068, 0),
      oval(0.05, -0.032, 0, 0.124, 0.056, 0.057),
      oval(-0.012, -0.008, 0, 0.069, 0.059, 0.056),
    ]);
    const arm = Geo.capsule(0.059, SLEEVE - 0.039, 3, 8).translate(0, -SLEEVE / 2, 0);
    const forearm = Geo.combine([
      Geo.cylinder(0.044, 0.029, 0.245, 8).translate(0, -0.122, 0),
      oval(0.007, -0.291, 0, 0.043, 0.078, 0.034),
    ]);
    this.torso = upperBody(torso, head, hair, n);
    const { skinTint, hairTint } = this.torso.geometry.attributes;
    // Left/right share a draw per limb type, even with articulated elbows and shoes.
    const pair = (g) => new Geo.Batch(g, new Geo.Finish({ roughness: 0.85 }), 2 * n);
    this.legs = pair(thigh);
    this.shins = pair(shin);
    this.arms = pair(arm);
    this.forearms = pair(forearm);
    this.feet = pair(shoe);
    const c = new Geo.Pigment();
    this.people.forEach((p, i) => {
      const shirt = SHIRTS[Math.floor(rnd() * SHIRTS.length)];
      this.torso.setColorAt(i, c.set(shirt));
      const skin = SKIN[Math.floor(rnd() * SKIN.length)];
      c.set(skin).toArray(skinTint.array, 3 * i);
      const pants = PANTS[Math.floor(rnd() * PANTS.length)];
      c.set(HAIR[Math.floor(rnd() * HAIR.length)]).toArray(hairTint.array, 3 * i);
      p.shoes = SHOES[Math.floor(rnd() * SHOES.length)];
      for (let j = 2 * i; j < 2 * i + 2; j++) {
        this.arms.setColorAt(j, c.set(shirt));
        this.forearms.setColorAt(j, c.set(skin));
        this.legs.setColorAt(j, c.set(pants));
        this.shins.setColorAt(j, c.set(pants));
        this.feet.setColorAt(j, c.set(p.shoes));
      }
    });
    this.meshes = [this.torso, this.legs, this.shins, this.arms, this.forearms, this.feet];
    for (const m of this.meshes) {
      m.instanceMatrix.setUsage(Geo.dynamic);
      m.castShadow = true;
      m.frustumCulled = false;
    }
    this._batches = this.meshes.map((mesh) => ({ mesh, stride: mesh.count === n ? 1 : 2 }));
    this._outfits = [];
    const track = (attribute, stride) => {
      if (!attribute) return;
      attribute.setUsage(Geo.dynamic);
      this._outfits.push({ attribute, source: attribute.array.slice(), size: stride * 3 });
    };
    for (const { mesh, stride } of this._batches) track(mesh.instanceColor, stride);
    track(skinTint, 1);
    track(hairTint, 1);
    this._packed = Int32Array.from(this.people, (_, i) => i);
    this._clip = new Geo.Pose();
    this._frustum = new Geo.Volume();
    // Keep nearby casters and reflected pedestrians just outside the main view.
    this._bounds = new Geo.Ball(new Geo.Point(), 48);
    this._m = new Geo.Pose();
    this._l = new Geo.Pose();
    this._q = new Geo.Rotation();
    this._p = new Geo.Point();
    this._s = new Geo.Point();
    this._up = new Geo.Point(0, 1, 0);
    this._shin = new Geo.Pose();
    console.info('[pedestrians]', n, 'on', this.paths.length, 'walkways');
  }

  update(dt, t, camera, visibleOnly = false) {
    let visible = 0,
      changed = false;
    const windowTest = typeof visibleOnly === 'function';
    if (visibleOnly && !windowTest) {
      this._clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this._frustum.setFromProjectionMatrix(this._clip);
    }
    const cam = camera.position;
    const padding =
      windowTest && Number.isFinite(visibleOnly.halfWidth)
        ? visibleOnly.halfWidth + this._bounds.radius
        : null;
    // Small pilot populations stay on the direct path.
    const index =
      this.people.length >= 32 && this.traffic?.cars.length >= 24
        ? this._sidewalk.rebuild(this.traffic.cars)
        : null;
    const horn = dt > 0 && this.traffic?.pedestrianHorn;
    if (horn) this.traffic.pedestrianHorn = false;
    const space = this.space;
    space?.begin(this.traffic?.walker, dt);
    let moving;
    this.people.forEach((p, id) => {
      const before = p.s,
        direction = p.dir;
      if (p.pair < 0 && this.people[id - 1]?.pair === -p.pair) {
        // Share the leader's decision even when it was culled from the view.
        const leader = this.people[id - 1];
        p.s = leader.s;
        p.dir = leader.dir;
        p.pause = leader.pause;
        p.social = leader.social;
        p.restAt = leader.restAt;
        p.speed = leader.speed;
        p.walkSpeed = leader.walkSpeed;
        p.pivot = leader.pivot;
        p.escape = leader.escape;
      } else {
        const companion = p.pair > 0 && this.people[id + 1]?.pair === -p.pair ? this.people[id + 1] : null;
        moving = advanceWalker(
          p,
          dt,
          t,
          this.traffic,
          index,
          companion,
          this.people,
          horn,
          space?.get(p)?.wait
        );
        if (!moving && dt > 0 && p.walkSpeed !== undefined) p.walkSpeed = 0;
      }
      const ds = (p.s - before) * direction;
      if (ds < 0) p.reverseTravel -= ds;
      p.travel += Math.abs(ds);
      const run = p.escape?.speed > 2 ? 1 : 0;
      if (run || p.run) p.run += Geo.scalar.clamp(run - p.run, -dt * 6, dt * 6);
      // A real escape interrupts the rest immediately, but avoid snapping
      // the whole body through 90 degrees in a single rendered frame.
      if (p.social) p.facingOffset = socialTurn(p);
      else if (p.facingOffset) p.facingOffset -= Geo.scalar.clamp(p.facingOffset, -5 * dt, 5 * dt);
      const segment = walkSegment(p);
      if (padding !== null && outsideWindow(p, segment, cam, padding)) return;
      const q = sample(p.path, p.s, segment);
      const heading = q.h + (p.dir < 0 ? Math.PI : 0) + p.facingOffset + pivotOffset(p);
      const nx = -Math.sin(q.h),
        ny = Math.cos(q.h); // lateral offset keeps people from walking single file
      const x = q.x + nx * p.side,
        y = q.y + ny * p.side;
      const body =
        space && (this.traffic?.walker || space.get(p)) && !this.reactions?.get(p)?.hit
          ? space.place(p, x, y, q.z, heading, dt)
          : null;
      this._p.set(body?.x ?? x, (body?.z ?? q.z) + 0.02, -(body?.y ?? y));
      // Simulation stays in ID order. Pack only the visible poses, preserving
      // the original outfit even when the preceding people change every frame.
      if (windowTest) {
        if (!visibleOnly(this._p, this._bounds.radius)) return;
      } else if (visibleOnly) {
        this._bounds.center.copy(this._p);
        if (!this._frustum.intersectsSphere(this._bounds)) return;
      }
      const i = visible++;
      if (this._packed[i] !== id) {
        changed = true;
        this._packed[i] = id;
        for (const { attribute, source, size } of this._outfits) {
          for (let a = 0; a < size; a++) attribute.array[i * size + a] = source[id * size + a];
        }
      }
      // skip animating people far from the camera (they still move)
      const far = this._p.distanceToSquared(cam) > 250 * 250;
      const walking = moving && !far;
      const phaseT = walkPhase(p);
      const stride = walking ? Math.sin(phaseT) : 0;
      const bob = walking ? 0.012 - 0.045 * stride * stride : 0;
      this._p.y += bob * p.scale;
      this._q.setFromAxisAngle(this._up, heading);
      this._s.setScalar(p.scale);
      this._m.compose(this._p, this._q, this._s);
      this.torso.setMatrixAt(i, this._m);
      // Solve the equal-length thigh and shin from each ankle. Lift only
      // the advancing foot and keep the supporting sole parallel to the path.
      const advance = walking ? Math.cos(phaseT) : 0;
      for (let k = 0; k < 2; k++) {
        const side = k === 0 ? 1 : -1,
          j = 2 * i + k;
        const ankle = 0.073 + 0.123 * Math.max(0, side * advance) ** 2;
        const step = side * stride * 0.283,
          drop = HIP + bob - ankle;
        const half = Math.acos(Math.min(1, Math.hypot(step, drop) / (THIGH + SHIN)));
        const thighM = this._l
          .makeRotationZ(Math.atan2(step, drop) + half)
          .setPosition(0, HIP, side * 0.09)
          .premultiply(this._m);
        this.legs.setMatrixAt(j, thighM);
        this._shin.makeRotationZ(-2 * half).setPosition(0, -THIGH, 0);
        this.shins.setMatrixAt(j, this._shin.premultiply(thighM));
        this._shin.makeTranslation(step, ankle - bob, side * 0.09);
        this.feet.setMatrixAt(j, this._shin.premultiply(this._m));

        this._l.makeRotationZ(-side * stride * 0.35 - 0.12).setPosition(0, HIP + 0.519, side * 0.204);
        this.arms.setMatrixAt(j, this._l.premultiply(this._m));
        this._shin.makeRotationZ(0.24 - 0.085 * side * stride).setPosition(0, -SLEEVE, 0);
        this.forearms.setMatrixAt(j, this._shin.premultiply(this._l));
      }
    });
    space?.end();
    for (const { mesh, stride } of this._batches) {
      mesh.count = visible * stride;
      if (!visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (changed) for (const { attribute } of this._outfits) attribute.needsUpdate = true;
  }
}
