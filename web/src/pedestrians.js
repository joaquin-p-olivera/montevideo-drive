// Pedestrians walking the sidewalks: low-poly instanced figures with swinging legs and arms.
import * as THREE from 'three';
import { crossingPaths, vehicleAhead } from './pedestrian-crossings.mjs';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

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
  return new THREE.SphereGeometry(1, 8, 6).scale(rx, ry, rz).translate(x, y, z);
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
  const g = new THREE.LatheGeometry(
    prof.map(([r, y]) => new THREE.Vector2(r, y)),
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
    g.setAttribute('bodyPart', new THREE.BufferAttribute(part, 1));
  });
  const geometry = mergeGeometries(pieces);
  for (const name of ['skinTint', 'hairTint']) {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(3 * count), 3));
  }
  const material = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      `
      attribute float bodyPart;
      attribute vec3 skinTint, hairTint;
      flat varying float bodyRoughness;
    ` +
      shader.vertexShader.replace(
        '#include <color_vertex>',
        `
      #include <color_vertex>
      bodyRoughness = .85;
      if (bodyPart == 1.) {
        vColor.rgb = skinTint;
        bodyRoughness = .6;
      } else if (bodyPart == 2.) {
        vColor.rgb = hairTint;
        bodyRoughness = .9;
      }
    `
      );
    shader.fragmentShader =
      'flat varying float bodyRoughness;\n' +
      shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = bodyRoughness;'
      );
  };
  const body = new THREE.InstancedMesh(geometry, material, count);
  // Keep USE_INSTANCING_COLOR defined even for ?people=0 (no setColorAt).
  body.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * count), 3);
  return body;
}

function cumulative(pts) {
  const out = [0];
  for (let i = 1; i < pts.length; i++)
    out.push(out[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return out;
}

function sample(path, s) {
  const L = path.lengths,
    P = path.pts;
  let i = 1;
  while (i < L.length - 1 && L[i] < s) i++;
  const t = (s - L[i - 1]) / Math.max(L[i] - L[i - 1], 1e-6);
  const a = P[i - 1],
    b = P[i];
  return {
    x: a[0] + (b[0] - a[0]) * t,
    y: a[1] + (b[1] - a[1]) * t,
    z: a[2] + (b[2] - a[2]) * t,
    h: Math.atan2(b[1] - a[1], b[0] - a[0]),
  };
}

function advanceWalker(p, dt, t, traffic) {
  const path = p.path,
    len = path.lengths.at(-1);
  if (p.pause > 0) {
    p.pause -= dt;
    return false;
  }
  const step = p.dir * p.speed;
  const next = p.s + step * dt;
  // Test the light only before entering. A late change never strands a
  // pedestrian in the carriageway. Check both approaches from the curb.
  if (path.dir) {
    const gate = path.lengths[p.dir > 0 ? path.start : path.end];
    if ((p.s - gate) * p.dir <= 0 && (next - gate) * p.dir > 0) {
      const duration = path.length / p.speed;
      const [x, y] = path.pts[p.dir > 0 ? path.start : path.end];
      if (
        !traffic.lights.canCross(path.x, path.y, path.dir, t, duration) ||
        vehicleAhead(traffic, x, y, path.dir[0] * step, path.dir[1] * step, duration)
      ) {
        p.s = gate;
        return false;
      }
    }
  }
  if (traffic) {
    const q = sample(path, p.s);
    const c = Math.cos(q.h),
      s = Math.sin(q.h);
    if (vehicleAhead(traffic, q.x - s * p.side, q.y + c * p.side, step * c, step * s, 1.8)) return false;
  }
  p.s = next;
  if (p.s < 0 || p.s > len) {
    p.dir *= -1;
    p.s = THREE.MathUtils.clamp(p.s, 0, len);
    if (Math.random() < 0.3) p.pause = 1 + Math.random() * 3;
  }
  return true;
}

export class Pedestrians {
  constructor(walkways, count, traffic, signals = [], arrays) {
    this.traffic = traffic;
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
        pause: 0,
      });
    }
    const n = this.people.length;
    if (n && traffic && signals.length) {
      const crossings = crossingPaths(signals, traffic.ground, arrays);
      // Reserve one walker per surveyed midblock crossing without increasing
      // the global crowd budget or changing the other walkers' seeded paths.
      crossings.slice(0, n).forEach((path, i) => {
        path.lengths = cumulative(path.pts);
        Object.assign(this.people[n - 1 - i], { path, dir: 1, s: i % 2 ? 0 : 5, side: 0, speed: 1.65 });
      });
    }
    // torso + arms are separate so arms can swing; legs pivot at the hip
    const torso = torsoGeometry();
    const head = mergeGeometries([
      new THREE.SphereGeometry(0.105, 14, 10).scale(0.95, 1.15, 0.9).translate(0.01, HIP + 0.78, 0),
      new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8).translate(0, HIP + 0.65, 0),
      oval(0.106, HIP + 0.766, 0, 0.021, 0.024, 0.016),
      ...[-1, 1].map((side) => oval(0.002, HIP + 0.77, side * 0.092, 0.019, 0.03, 0.011)),
    ]);
    const hair = new THREE.SphereGeometry(0.112, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)
      .scale(1.0, 1.1, 0.95)
      .rotateZ(0.35)
      .translate(-0.01, HIP + 0.8, 0);
    const thigh = new THREE.CapsuleGeometry(0.075, THIGH - 0.1, 3, 8).translate(0, -THIGH / 2, 0);
    const shin = new THREE.CapsuleGeometry(0.061, SHIN - 0.09, 3, 8).translate(0, -SHIN / 2, 0);
    const shoe = mergeGeometries([
      new THREE.BoxGeometry(0.244, 0.026, 0.104).translate(0.044, -0.068, 0),
      oval(0.05, -0.032, 0, 0.124, 0.056, 0.057),
      oval(-0.012, -0.008, 0, 0.069, 0.059, 0.056),
    ]);
    const arm = new THREE.CapsuleGeometry(0.059, SLEEVE - 0.039, 3, 8).translate(0, -SLEEVE / 2, 0);
    const forearm = mergeGeometries([
      new THREE.CylinderGeometry(0.044, 0.029, 0.245, 8).translate(0, -0.122, 0),
      oval(0.007, -0.291, 0, 0.043, 0.078, 0.034),
    ]);
    this.torso = upperBody(torso, head, hair, n);
    const { skinTint, hairTint } = this.torso.geometry.attributes;
    // Left/right share a draw per limb type, even with articulated elbows and shoes.
    const pair = (g) =>
      new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.85 }), 2 * n);
    this.legs = pair(thigh);
    this.shins = pair(shin);
    this.arms = pair(arm);
    this.forearms = pair(forearm);
    this.feet = pair(shoe);
    const c = new THREE.Color();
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
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = true;
      m.frustumCulled = false;
    }
    this._batches = this.meshes.map((mesh) => ({ mesh, stride: mesh.count === n ? 1 : 2 }));
    this._outfits = [];
    const track = (attribute, stride) => {
      if (!attribute) return;
      attribute.setUsage(THREE.DynamicDrawUsage);
      this._outfits.push({ attribute, source: attribute.array.slice(), size: stride * 3 });
    };
    for (const { mesh, stride } of this._batches) track(mesh.instanceColor, stride);
    track(skinTint, 1);
    track(hairTint, 1);
    this._packed = Int32Array.from(this.people, (_, i) => i);
    this._clip = new THREE.Matrix4();
    this._frustum = new THREE.Frustum();
    // Keep nearby casters and reflected pedestrians just outside the main view.
    this._bounds = new THREE.Sphere(new THREE.Vector3(), 48);
    this._m = new THREE.Matrix4();
    this._l = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._shin = new THREE.Matrix4();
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
    this.people.forEach((p, id) => {
      const moving = advanceWalker(p, dt, t, this.traffic);
      const q = sample(p.path, p.s);
      const heading = q.h + (p.dir < 0 ? Math.PI : 0);
      const nx = -Math.sin(q.h),
        ny = Math.cos(q.h); // lateral offset keeps people from walking single file
      const x = q.x + nx * p.side,
        y = q.y + ny * p.side;
      this._p.set(x, q.z + 0.02, -y);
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
      const phaseT = t * p.speed * 5.2 + p.phase;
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
    for (const { mesh, stride } of this._batches) {
      mesh.count = visible * stride;
      if (!visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (changed) for (const { attribute } of this._outfits) attribute.needsUpdate = true;
  }
}
