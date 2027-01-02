import { Vector3 as V } from '@babylonjs/core';

// Reduced coordinates on the live rig. The pelvis trajectory belongs to
// the encounter/vehicle solver. Joint motors can yield without stretching
// a bone or moving the walker's collision capsule out of its reserved path.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const degrees = 180 / Math.PI;
const position = (node) => node.computeWorldMatrix(true).getTranslation();

// Pitch limits (degrees), natural frequency (rad/s), effective inertia
// (kg m²), permitted tracking error, distal contact and its radius (m).
const links = {
  Pelvis: [-88, 96, 29, 6, 7, 'Spine2', 0.15],
  Spine1: [-17, 8, 24, 3, 5, 'Neck', 0.13],
  Neck: [-19, 19, 25, 0.18, 6, 'Head', 0.15],
  Thigh: [-28, 122, 26, 1.8, 13, 'Calf', 0.078],
  Calf: [-132, 0, 24, 0.38, 16, 'Foot', 0.096],
  UpperArm: [-42, 144, 18, 0.32, 26, 'Forearm', 0.07],
  Forearm: [3, 130, 21, 0.082, 22, 'Hand', 0.08],
};

// Semi-implicit PD servo in degrees. Interpolate within a sample and
// feed forward part of the target speed so a fast step can still land.
// Discard outward velocity at a stop, including the tracking envelope.
function advance(axis, target, dt, frequency, lo, hi, limit) {
  const n = Math.ceil(dt * 120);
  const h = dt / n;
  const speed = (target - axis.target) / dt;
  for (let i = 1; i <= n; i++) {
    const goal = axis.target + speed * h * i;
    const drive = frequency ** 2 * (goal - axis.angle) + 1.65 * frequency * (0.55 * speed - axis.speed);
    axis.speed = clamp(axis.speed + (drive + axis.load) * h, -530, 530);
    const next = axis.angle + axis.speed * h;
    axis.angle = clamp(next, Math.max(lo, goal - limit), Math.min(hi, goal + limit));
    if ((next - axis.angle) * axis.speed > 0) axis.speed = 0;
  }
  axis.target = target;
  return axis.angle;
}

function acceleration(pivot, end, force, axis, inertia) {
  const torque = V.Cross(end.subtract(pivot), force);
  return clamp((V.Dot(torque, axis) * degrees) / inertia, -3400, 3400);
}

// Penalty force against a nearby oriented vehicle or street container.
function press(force, p, radius, b) {
  if (p.y < b.base - radius || p.y > b.base + b.height + radius) return;
  const c = Math.cos(b.heading),
    s = Math.sin(b.heading);
  const u = (p.x - b.x) * c - (p.z - b.z) * s;
  const v = (p.x - b.x) * s + (p.z - b.z) * c;
  const du = b.half + radius - Math.abs(u),
    dv = b.width + radius - Math.abs(v);
  if (du <= 0 || dv <= 0) return;
  const top = b.base + b.height + radius - p.y;
  const f = Math.min(85, 850 * Math.min(du, dv, top));
  if (top < Math.min(du, dv)) force.y += f;
  else if (du < dv) {
    force.x += f * Math.sign(u) * c;
    force.z -= f * Math.sign(u) * s;
  } else {
    force.x += f * Math.sign(v) * s;
    force.z += f * Math.sign(v) * c;
  }
}

export function activeRagdoll(actor, body, event) {
  const joints = new Map();
  const vehicle = event.speed !== undefined;
  const energy = Math.min(1.25, (vehicle ? event.speed : event.strength) / 4.6);
  const yaw = actor.mesh.rotation.y;
  const front = vehicle ? event.dx * Math.cos(yaw) - event.dz * Math.sin(yaw) : event.front;
  const side = vehicle
    ? clamp(event.offset - event.dx * Math.sin(yaw) - event.dz * Math.cos(yaw), -1, 1)
    : event.side;
  let last = 0,
    dt,
    age,
    gain;
  function begin(t) {
    age = t;
    dt = t - last;
    if (dt < 0 || dt > 0.12) {
      joints.clear();
      dt = 0;
    }
    last = t;
    // Relax on impact, regain muscle tone before pushing up.
    gain = 0.77 + 0.36 * clamp((age - (event.duration > 2 ? 0.85 : 0.26)) / 0.47, 0, 1);
  }

  function rotate(name, blend, pitch, roll = 0, twist = 0) {
    const prefix = name[1] === ' ' ? name.slice(0, 2) : '';
    const part = name.slice(prefix.length);
    const spec = links[part];
    if (!spec) return body.rotate(name, blend, pitch, roll, twist);
    const [lo, hi, frequency, inertia, limit, end, radius] = spec;
    const sign = prefix === 'L ' ? 1 : -1;
    const arm = part === 'UpperArm';
    const near = sign * side;
    // A bumper loads the legs first, a shoulder check loads the trunk.
    const reflex = energy * clamp(age / 0.14, 0, 1) * clamp((0.77 - age) / 0.39, 0, 1);
    if (arm) {
      pitch += (15 * front + 23 * near) * reflex;
      roll += sign * (19 - 9 * near) * reflex;
    }
    if (part === 'Forearm') pitch += (vehicle ? 32 : 15 - 12 * near) * reflex;
    if (part === 'Thigh') pitch += (vehicle ? 14 : 9) * near * reflex;
    if (part === 'Calf') pitch -= (8 + 7 * near) * reflex;
    if (part === 'Neck') pitch -= 8 * reflex;
    pitch = clamp(pitch, lo, hi);
    let joint = joints.get(name);
    if (!joint) {
      const kick = {
        Pelvis: vehicle ? 205 * front : -130 * front,
        Spine1: -118 * front,
        Neck: -105,
        Thigh: (vehicle ? 310 : 140) * near,
        Calf: -170,
        UpperArm: 340 * near,
        Forearm: 240,
      };
      const axis = (target, impulse) => ({
        angle: target,
        target,
        speed: age <= 0.12 ? energy * impulse : 0,
        load: 0,
      });
      joint = {
        hinge: body.joints[name],
        end: body.nodes[prefix + end],
        inertia,
        radius,
        pitch: axis(pitch, kick[part]),
        roll: arm ? axis(roll, sign * 300) : null,
      };
      joints.set(name, joint);
    }
    if (dt > 0) {
      advance(joint.pitch, pitch, dt, frequency * gain, lo, hi, limit);
      if (joint.roll) advance(joint.roll, clamp(roll, -85, 85), dt, frequency * gain, -85, 85, 20);
    }
    body.rotate(name, blend, joint.pitch.angle, joint.roll?.angle ?? roll, twist);
    return joint.pitch.angle;
  }

  // Sample after root support. Project gravity and contact forces back
  // through the lever arms of this pose for the next integration step.
  function finish(people) {
    if (!(dt > 0)) return;
    const origin = actor.mesh.position;
    const nearby = [];
    for (const group of [people.barriers, people.impactVehicles])
      for (const b of group ?? [])
        if (Math.abs(b.x - origin.x) < b.half + 6 && Math.abs(b.z - origin.z) < b.half + 6) nearby.push(b);
    for (const j of joints.values()) {
      const p = position(j.end),
        pivot = position(j.hinge.node);
      const radius = j.radius * actor.mesh.scaling.y;
      const y = people.supportHeight?.(p.x, p.z);
      const floor = Number.isFinite(y) && Math.abs(y - origin.y) < 1 ? y : origin.y;
      const gap = p.y - radius - floor;
      const normal = j.last ? (p.y - j.last.y) / dt : 0;
      const force = new V(0, -9.81 * j.inertia * 2, 0);
      if (gap < 0.025) force.y += clamp(1400 * (0.025 - gap) - 26 * normal, 0, 110);
      for (const b of nearby) press(force, p, radius, b);
      j.last = p;
      const axis = (k) => V.TransformNormal(j.hinge[k], j.hinge.node.parent.getWorldMatrix()).normalize();
      j.pitch.load = acceleration(pivot, p, force, axis('pitch'), j.inertia);
      if (j.roll) j.roll.load = acceleration(pivot, p, force, axis('roll'), j.inertia);
    }
  }
  return { event, begin, rotate, finish };
}
