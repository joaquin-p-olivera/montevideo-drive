// Pedestrians walking the sidewalks: low-poly instanced figures with swinging legs and arms.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SHIRTS = [0x2b4c7e, 0xb33a3a, 0xe8e4da, 0x3d6b4f, 0x222222, 0xd6a03a, 0x7a4f8a, 0x8fa3b8, 0xc76b8e];
const PANTS = [0x2c3e5c, 0x1e1e1e, 0x5a5048, 0x3b4a5a, 0x8a7d6b];
const SKIN = [0xe8c4a8, 0xd2a07e, 0xa8714f, 0x6e4a33, 0xf1d3bd];
const HAIR = [0x1b1410, 0x3a2516, 0x5c3b22, 0x8a6a45, 0x2a2a2a, 0xb9b2a8, 0x0e0e0e];
const SHOES = [0x111111, 0xeeeeee, 0x3b2a1e, 0x2d3a55];
const HIP = 0.92;
const THIGH = 0.44, SHIN = 0.44;

// torso: a lathe with shoulders wider than the waist, flattened front-to-back
function torsoGeometry() {
  const prof = [[0.0, 0], [0.155, 0.0], [0.165, 0.12], [0.150, 0.28], [0.165, 0.42], [0.195, 0.52], [0.185, 0.58], [0.07, 0.64], [0.0, 0.645]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 14);
  return g.scale(0.62, 1, 1).translate(0, HIP - 0.02, 0);
}

function cumulative(pts) {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return out;
}

function sample(path, s) {
  const L = path.lengths, P = path.pts;
  let i = 1;
  while (i < L.length - 1 && L[i] < s) i++;
  const t = (s - L[i - 1]) / Math.max(L[i] - L[i - 1], 1e-6);
  const a = P[i - 1], b = P[i];
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t, h: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

export class Pedestrians {
  constructor(walkways, count) {
    this.paths = walkways.map((pts) => ({ pts, lengths: cumulative(pts) })).filter((p) => p.lengths[p.lengths.length - 1] > 10);
    let seed = 7;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const total = this.paths.reduce((a, p) => a + p.lengths[p.lengths.length - 1], 0);
    this.people = [];
    for (let i = 0; i < count && this.paths.length; i++) {
      let r = rnd() * total, path = this.paths[0];
      for (const p of this.paths) { r -= p.lengths[p.lengths.length - 1]; if (r <= 0) { path = p; break; } }
      const len = path.lengths[path.lengths.length - 1];
      this.people.push({ path, s: rnd() * len, dir: rnd() < 0.5 ? 1 : -1, speed: 1.0 + rnd() * 0.6,
        side: (rnd() - 0.5) * 1.2, scale: 0.9 + rnd() * 0.2, phase: rnd() * 6.28, pause: 0 });
    }
    const n = this.people.length;
    // torso + arms are separate so arms can swing; legs pivot at the hip
    const torso = torsoGeometry();
    const head = mergeGeometries([
      new THREE.SphereGeometry(0.105, 14, 10).scale(0.95, 1.15, 0.9).translate(0.01, HIP + 0.78, 0),
      new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8).translate(0, HIP + 0.65, 0),
    ].map((g) => g.toNonIndexed()));
    const hair = new THREE.SphereGeometry(0.112, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)
      .scale(1.0, 1.1, 0.95).rotateZ(0.35).translate(-0.01, HIP + 0.8, 0);
    const thigh = new THREE.CapsuleGeometry(0.075, THIGH - 0.1, 3, 8).translate(0, -THIGH / 2, 0);
    const shin = mergeGeometries([
      new THREE.CapsuleGeometry(0.058, SHIN - 0.1, 3, 8).translate(0, -SHIN / 2, 0),
      new THREE.BoxGeometry(0.24, 0.08, 0.1).translate(0.05, -SHIN - 0.02, 0),
    ].map((g) => g.toNonIndexed()));
    const arm = new THREE.CapsuleGeometry(0.048, 0.52, 3, 8).translate(0, -0.3, 0);
    const std = (opts) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...opts });
    this.torso = new THREE.InstancedMesh(torso, std({}), n);
    this.head = new THREE.InstancedMesh(head, std({ roughness: 0.6 }), n);
    this.hair = new THREE.InstancedMesh(hair, std({ roughness: 0.9 }), n);
    this.legs = [0, 1].map(() => new THREE.InstancedMesh(thigh, std({}), n));
    this.shins = [0, 1].map(() => new THREE.InstancedMesh(shin, std({}), n));
    this.arms = [0, 1].map(() => new THREE.InstancedMesh(arm, std({}), n));
    const c = new THREE.Color();
    this.people.forEach((p, i) => {
      const shirt = SHIRTS[Math.floor(rnd() * SHIRTS.length)];
      this.torso.setColorAt(i, c.set(shirt));
      this.arms.forEach((m) => m.setColorAt(i, c.set(shirt)));
      this.head.setColorAt(i, c.set(SKIN[Math.floor(rnd() * SKIN.length)]));
      const pants = PANTS[Math.floor(rnd() * PANTS.length)];
      this.legs.forEach((m) => m.setColorAt(i, c.set(pants)));
      this.shins.forEach((m) => m.setColorAt(i, c.set(pants)));
      this.hair.setColorAt(i, c.set(HAIR[Math.floor(rnd() * HAIR.length)]));
      p.shoes = SHOES[Math.floor(rnd() * SHOES.length)];
    });
    this.meshes = [this.torso, this.head, this.hair, ...this.legs, ...this.shins, ...this.arms];
    for (const m of this.meshes) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = true;
      m.frustumCulled = false;
    }
    this._m = new THREE.Matrix4(); this._l = new THREE.Matrix4(); this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._e = new THREE.Euler();
    console.info('[pedestrians]', n, 'on', this.paths.length, 'walkways');
  }

  update(dt, t, camera) {
    const cam = camera.position;
    this.people.forEach((p, i) => {
      const len = p.path.lengths[p.path.lengths.length - 1];
      if (p.pause > 0) p.pause -= dt;
      else {
        p.s += p.dir * p.speed * dt;
        if (p.s < 0 || p.s > len) { // turn around at the end of the block, sometimes after a short stop
          p.dir *= -1; p.s = THREE.MathUtils.clamp(p.s, 0, len);
          if (Math.random() < 0.3) p.pause = 1 + Math.random() * 3;
        }
      }
      const q = sample(p.path, p.s);
      const heading = q.h + (p.dir < 0 ? Math.PI : 0);
      const nx = -Math.sin(q.h), ny = Math.cos(q.h); // lateral offset keeps people from walking single file
      const x = q.x + nx * p.side, y = q.y + ny * p.side;
      this._p.set(x, q.z + 0.02, -y);
      // skip animating people far from the camera (they still move)
      const far = this._p.distanceToSquared(cam) > 250 * 250;
      const walking = p.pause <= 0;
      const swing = walking && !far ? Math.sin(t * p.speed * 5.2 + p.phase) * 0.5 : 0;
      const bob = walking ? Math.abs(Math.sin(t * p.speed * 5.2 + p.phase)) * 0.04 : 0;
      this._p.y += bob;
      this._q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
      this._s.setScalar(p.scale);
      this._m.compose(this._p, this._q, this._s);
      this.torso.setMatrixAt(i, this._m);
      this.head.setMatrixAt(i, this._m);
      this.hair.setMatrixAt(i, this._m);
      // legs: thigh swings at the hip, the shin bends at the knee on the back swing
      const phaseT = t * p.speed * 5.2 + p.phase;
      [[0, 0.09, swing, Math.cos(phaseT)], [1, -0.09, -swing, -Math.cos(phaseT)]].forEach(([k, side, a, c]) => {
        const knee = walking && !far ? Math.max(0, -c) * 0.7 + 0.05 : 0;
        this._l.makeRotationZ(a).setPosition(0, HIP, side);
        const thighM = this._l.clone().premultiply(this._m);
        this.legs[k].setMatrixAt(i, thighM);
        const shinL = new THREE.Matrix4().makeRotationZ(-knee).setPosition(0, -THIGH, 0);
        this.shins[k].setMatrixAt(i, shinL.premultiply(thighM));
      });
      [[this.arms[0], 0.21, HIP + 0.56, -swing * 0.8], [this.arms[1], -0.21, HIP + 0.56, swing * 0.8]].forEach(([mesh, side, h, a]) => {
        this._l.makeRotationZ(a).setPosition(0, h, side);
        mesh.setMatrixAt(i, this._l.premultiply(this._m));
      });
    });
    for (const m of this.meshes) m.instanceMatrix.needsUpdate = true;
  }
}
