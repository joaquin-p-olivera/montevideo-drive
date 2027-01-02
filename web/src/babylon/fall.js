import { Vector3 as V, Quaternion as Q } from '@babylonjs/core';

const step = 1 / 90;
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const world = (n) => n.computeWorldMatrix(true).getTranslation();
const sides = ['L ', 'R '];
const limbs = [
  ['Thigh', 'Calf', 'Foot'],
  ['UpperArm', 'Forearm', 'Hand'],
];
// Verlet particles, lengths measured on the live rig. Cross braces keep the
// torso rigid. Min/max chords limit elbow and knee flexion without scaling bones.
export function skeleton(nodes, hit) {
  const particles = {},
    links = [];
  function add(name, radius, weight, kick) {
    const p = world(nodes[name]);
    const speed = Math.min(7, hit.speed * 0.73) * kick;
    const v = new V(hit.dx * speed, speed * 0.16, hit.dz * speed);
    particles[name] = { p, old: p.subtract(v.scale(step)), radius, weight };
  }
  function link(a, b, min, max) {
    const i = particles[a],
      j = particles[b],
      rest = V.Distance(i.p, j.p);
    links.push({ i, j, min: min ?? rest, max: max ?? rest });
    return rest;
  }
  add('Pelvis', 0.16, 0.35, 1);
  add('Neck', 0.14, 0.4, 0.58);
  add('Head', 0.175, 0.65, 0.5);
  link('Pelvis', 'Neck');
  link('Neck', 'Head');
  link('Pelvis', 'Head');
  const core = ['Pelvis', 'Neck'];
  for (const side of sides) {
    const k = 1 + (side === 'L ' ? 1 : -1) * hit.offset * 0.28;
    for (const [a, b, c] of limbs) {
      const leg = a === 'Thigh';
      add(side + a, leg ? 0.115 : 0.095, 0.55, (leg ? 1 : 0.56) * k);
      add(side + b, 0.085, 0.92, (leg ? 1.15 : 0.36) * k);
      add(side + c, leg ? 0.105 : 0.074, 1.2, (leg ? 0.36 : 0.18) * k);
      const length = link(side + a, side + b) + link(side + b, side + c);
      link(side + a, side + c, length * (leg ? 0.53 : 0.4), length * 0.997);
      link(leg ? 'Neck' : 'Pelvis', side + b, leg ? 0.78 : 0.36, Infinity);
      for (const other of core) link(other, side + a);
      core.push(side + a);
    }
  }
  link('L Calf', 'R Calf', 0.145, 0.48);
  link('L Foot', 'R Foot', 0.14, 0.76);
  for (const side of sides) link('Neck', side + 'Foot', 0.95, Infinity);
  const points = Object.values(particles);
  function advance(height, boxes) {
    for (const { p, old } of points) {
      const v = p.subtract(old).scaleInPlace(0.992);
      v.y = Math.min(v.y, step * 1.28);
      if (v.length() > step * 8) v.normalize().scaleInPlace(step * 8);
      old.copyFrom(p);
      p.addInPlace(v);
      p.y -= 9.81 * step * step;
    }
    for (let pass = 0; pass < 6; pass++) {
      for (const { i, j, min, max } of links) {
        const x = i.p.x - j.p.x,
          y = i.p.y - j.p.y,
          z = i.p.z - j.p.z;
        const d = Math.sqrt(x * x + y * y + z * z) || 1e-6;
        if (d >= min && d <= max) continue;
        const f = (1 - (d < min ? min : max) / d) / (i.weight + j.weight);
        i.p.x -= x * f * i.weight;
        i.p.y -= y * f * i.weight;
        i.p.z -= z * f * i.weight;
        j.p.x += x * f * j.weight;
        j.p.y += y * f * j.weight;
        j.p.z += z * f * j.weight;
      }
      for (const joint of points) {
        const { p, old, radius } = joint;
        if (!pass || pass === 5) joint.ground = height(p.x, p.z);
        let floor = joint.ground;
        for (const box of boxes) {
          const c = Math.cos(box.heading),
            s = Math.sin(box.heading);
          const u = (p.x - box.x) * c - (p.z - box.z) * s,
            w = (p.x - box.x) * s + (p.z - box.z) * c;
          const du = box.half + radius - Math.abs(u),
            dw = box.width + radius - Math.abs(w);
          const top = box.base + box.height;
          if (du <= 0 || dw <= 0 || p.y > top + radius || p.y < box.base - radius) continue;
          const px = p.x,
            pz = p.z;
          if (p.y > top && top + radius - p.y < Math.min(du, dw)) floor = Math.max(floor, top);
          else if (du < dw) {
            p.x += Math.sign(u || 1) * du * c;
            p.z -= Math.sign(u || 1) * du * s;
          } else {
            p.x += Math.sign(w || 1) * dw * s;
            p.z += Math.sign(w || 1) * dw * c;
          }
          old.x += p.x - px;
          old.z += p.z - pz;
        }
        if (p.y < floor + radius) {
          p.y = floor + radius;
          old.y = p.y;
          old.x += (p.x - old.x) * 0.19;
          old.z += (p.z - old.z) * 0.19;
        }
      }
    }
  }
  return { particles, advance };
}

// Express the hinge axes in each parent's neutral frame once. Arbitrary
// world-space IK poles can flip when a limb extends or the body rolls over.
const radians = Math.PI / 180;
function hinges(nodes) {
  const joints = {};
  for (const name of [
    'Pelvis',
    'Spine',
    'Spine1',
    'Spine2',
    'Neck',
    'Head',
    ...sides.flatMap((side) =>
      ['Thigh', 'Calf', 'Foot', 'Clavicle', 'UpperArm', 'Forearm'].map((part) => side + part)
    ),
  ]) {
    const node = nodes[name];
    const inv = node.parent.computeWorldMatrix(true).clone().invert();
    const axis = (v) => V.TransformNormal(v, inv).normalize();
    joints[name] = {
      node,
      rest: node.rotationQuaternion.clone(),
      pitch: axis(V.Forward()),
      roll: axis(V.Right()),
      yaw: axis(V.Up()),
    };
  }
  const rotate = (name, w, p, r = 0, y = 0) => {
    const { node, rest, pitch, roll, yaw } = joints[name];
    const q = Q.RotationAxis(yaw, y * radians)
      .multiply(Q.RotationAxis(roll, r * radians))
      .multiply(Q.RotationAxis(pitch, p * radians))
      .multiply(rest);
    const current = node.rotationQuaternion;
    Q.SlerpToRef(current, q, w, current);
  };
  return { joints, rotate };
}

// Clip the extra travel of the hips against the near plane of a box.
// Starting inside the bumper is handled by the particle solver itself.
function limitCarry(center, goal, boxes) {
  for (const b of boxes) {
    if (center.y < b.base - 0.15 || center.y > b.base + b.height + 0.15) continue;
    const c = Math.cos(b.heading),
      s = Math.sin(b.heading);
    const x = center.x - b.x,
      z = center.z - b.z,
      dx = goal.x - center.x,
      dz = goal.z - center.z;
    let first = 0,
      last = 1;
    for (const [p, v, extent] of [
      [x * c - z * s, dx * c - dz * s, b.half + 0.15],
      [x * s + z * c, dx * s + dz * c, b.width + 0.15],
    ]) {
      if (Math.abs(v) < 1e-7) {
        if (Math.abs(p) > extent) last = -1;
        continue;
      }
      const a = (-extent - p) / v,
        bound = (extent - p) / v;
      first = Math.max(first, Math.min(a, bound));
      last = Math.min(last, Math.max(a, bound));
    }
    if (first > 0 && first <= last) {
      goal.x = center.x + dx * first;
      goal.z = center.z + dz * first;
    }
  }
}

export function bodyRig(actor) {
  const nodes = Object.fromEntries(actor.assets.transformNodes.map((n) => [n.name.slice(6), n]));
  return { nodes, ...hinges(nodes) };
}

export function fallController(actor, { nodes, rotate: passive } = bodyRig(actor)) {
  const root = nodes.Pelvis;
  let event, body, tick, base, angle;
  return (time, hit, sample, barriers = [], vehicles = [], motor) => {
    const rotate = motor?.rotate ?? passive;
    if (!hit) {
      event = null;
      body = null;
      return;
    }
    const age = time - hit.time;
    if (age < 0 || age >= hit.duration) return;
    const origin = actor.mesh.position;
    const scale = actor.mesh.scaling.y;
    const standing = world(root);
    const light = hit.speed < 2.8;
    if (hit !== event) {
      event = hit;
      base = origin.y;
      tick = 0;
      body = light ? null : skeleton(nodes, hit);
      const facing = actor.mesh.rotation.y;
      const lateral = hit.dx * Math.sin(facing) + hit.dz * Math.cos(facing);
      angle = Math.max(-1, Math.min(1, lateral + 0.32 * hit.offset));
    }
    const ground = (x, z) => {
      const h = sample?.(x, z);
      return Number.isFinite(h) && Math.abs(h - base) < 1 ? h : base;
    };
    const ramp = (a, b) => smooth((age - a) / (b - a));
    const end = hit.duration;
    const blend = ramp(0, 0.18) * (1 - ramp(end - 0.55, end));
    if (!blend) return;
    const start = 0.12;
    const land = 0.87 - Math.min(0.2, hit.speed * 0.019);
    const down = light ? 0 : ramp(start, land);
    const tuck = light ? 0 : ramp(0.04, land * 0.65) * (1 - ramp(land, land + 0.46));
    const sit = light ? 0 : ramp(end - 2.35, end - 1.48);
    const squat = light ? 0 : ramp(end - 1.57, end - 0.92);
    const stand = light ? 0 : ramp(end - 0.96, end - 0.12);
    const brace = sit * (1 - squat);
    const recoil = ramp(0, 0.23) * (1 - ramp(0.26, light ? 1.18 : 0.65));
    const settle = ramp(land - 0.12, land + 0.05) * (1 - ramp(land + 0.05, land + 0.32));
    const effort = squat * (1 - stand);
    const supine = down * (1 - sit);
    const pitch = light ? -9 * recoil : 88 * supine + 32 * brace - 17 * effort + 4 * settle * (1 - sit);
    const curl = light ? 5 * recoil : 10 * tuck + 17 * brace + 12 * effort;
    rotate(
      'Pelvis',
      blend,
      pitch,
      angle * (light ? 9 * recoil : 7 * recoil + 0.6 * supine),
      angle * 15 * down * (1 - stand)
    );
    rotate('Spine', blend, 0);
    rotate('Spine1', blend, -curl * 0.56);
    rotate('Spine2', blend, -curl * 0.44);
    rotate('Neck', blend, -7 * tuck - 6 * supine + 9 * effort);
    rotate('Head', blend, -6 * tuck - 3 * supine + 8 * effort, 0, -angle * 10 * supine);
    const hips = [];
    for (const [i, side] of sides.entries()) {
      const sign = i ? 1 : -1;
      const near = sign * angle;
      // Hip flexion is relative to the pelvis. Knees and elbows always close
      // on opposite sides of their neutral plane.
      const bend = light
        ? (23 + near * 9) * recoil
        : (36 + near * 15) * tuck +
          (22 + sign * 10) * supine +
          (71 + sign * 25) * brace +
          (111 + sign * 6) * effort;
      const hip = light ? bend * 0.56 : bend * 0.53 + brace * (48 - sign * 6) + effort * 69;
      const spreadHip = -sign * (light ? 6 * recoil : 6 * down * (1 - stand) + 5 * effort);
      const driven = rotate(side + 'Thigh', blend, hip, spreadHip);
      hips.push({ side, hip: driven ?? hip, spreadHip });
      rotate(side + 'Calf', blend, -bend);
      rotate(side + 'Foot', blend, Math.max(-25, Math.min(24, bend - hip - pitch * (1 - down + sit))));
      rotate(side + 'Clavicle', blend, 0);
      const arm = light ? (22 + near * 13) * recoil : 16 * tuck - 3 * supine - 22 * brace + 30 * effort;
      const spread = light ? 26 * recoil : 33 * tuck + 15 * supine + 8 * brace + 10 * effort;
      rotate(side + 'UpperArm', blend, arm, -sign * spread);
      rotate(side + 'Forearm', blend, light ? 22 * recoil : 33 * tuck + 3 * supine + 6 * brace + 13 * effort);
    }
    const goal = standing.clone();
    if (light) {
      goal.x += hit.dx * recoil * 0.115;
      goal.z += hit.dz * recoil * 0.115;
    } else {
      const center = body.particles.Pelvis.p;
      const target = Math.min(Math.round(age / step), 200);
      if (target > tick) {
        const boxes = [...barriers, ...vehicles].filter(
          (b) => Math.abs(b.x - center.x) < b.half + 3 && Math.abs(b.z - center.z) < b.half + 3
        );
        while (tick < target) {
          body.advance(ground, boxes);
          tick++;
        }
      }
      const follow = 1 - ramp(end - 1.65, end - 0.12);
      // Continue the momentum of the strike while the bumper brakes.
      const carry = Math.min(1.2, hit.speed * 0.15) * ramp(0.02, land);
      goal.x = center.x + carry * hit.dx;
      goal.z = center.z + carry * hit.dz;
      limitCarry(center, goal, barriers);
      limitCarry(center, goal, vehicles);
      goal.x = standing.x + (goal.x - standing.x) * follow;
      goal.z = standing.z + (goal.z - standing.z) * follow;
    }
    // Lift the entire skeleton from its lowest contact instead of pulling
    // individual joints through a curb. Hands can support the seated torso.
    let lift = -Infinity;
    function support(name, clearance) {
      const p = world(nodes[name]).addInPlace(goal.subtract(standing));
      lift = Math.max(lift, ground(p.x, p.z) + clearance * scale - p.y);
    }
    support('Pelvis', 0.145);
    support('Head', 0.145);
    support('Spine2', 0.15);
    for (const side of sides) {
      support(side + 'Hand', 0.047);
      support(side + 'Forearm', 0.068);
      support(side + 'UpperArm', 0.087);
    }
    // A back on the sidewalk can leave both heels over the roadway. Lower
    // each leg from the hip, preserving the signed knee hinge and its length.
    const drape = light ? 0 : ramp(land, land + 0.45) * (1 - ramp(end - 1.63, end - 1.05));
    for (const { side, hip, spreadHip } of hips) {
      if (drape > 0) {
        const ankle = world(nodes[side + 'Foot']).addInPlace(goal.subtract(standing));
        const error = ankle.y + lift - ground(ankle.x, ankle.z) - 0.097 * scale;
        const correction = Math.asin(Math.max(-0.25, Math.min(0.38, error / (0.76 * scale)))) / radians;
        passive(side + 'Thigh', 1, hip - drape * correction, spreadHip);
      }
      support(side + 'Foot', 0.097);
      support(side + 'Toe0', 0.01);
      support(side + 'Calf', 0.078);
    }
    goal.y += lift;
    root.position.copyFrom(
      V.TransformCoordinates(
        V.Lerp(standing, goal, blend),
        root.parent.computeWorldMatrix(true).clone().invert()
      )
    );
  };
}
