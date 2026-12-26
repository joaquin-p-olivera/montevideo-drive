import { Vector3 as V, Quaternion as Q } from '@babylonjs/core';

const step = 1 / 90;
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const world = (n) => n.computeWorldMatrix(true).getTranslation();
const sides = ['L ', 'R '];
const limbs = [
  ['Thigh', 'Calf', 'Foot'],
  ['UpperArm', 'Forearm', 'Hand'],
];
const up = V.Up();
function aim(node, tip, direction) {
  const inverse = node.parent.computeWorldMatrix(true).clone().invert();
  const from = V.TransformNormal(world(tip).subtract(world(node)), inverse).normalize();
  const to = V.TransformNormal(direction, inverse).normalize();
  const q = node.rotationQuaternion;
  q.copyFrom(Q.FromUnitVectorsToRef(from, to, Q.Identity()).multiply(q));
}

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

export function fallController(actor) {
  const nodes = Object.fromEntries(actor.assets.transformNodes.map((n) => [n.name.slice(6), n]));
  const root = nodes.Pelvis;
  let event, body, tick, base;
  return (time, hit, sample, barriers = [], vehicles = []) => {
    if (!hit) {
      event = null;
      body = null;
      return;
    }
    const age = time - hit.time;
    if (age < 0 || age >= hit.duration) return;
    const origin = actor.mesh.position;
    const ground = (x, z) => {
      const h = sample?.(x, z);
      return Number.isFinite(h) && Math.abs(h - base) < 1 ? h : base;
    };
    const dir = new V(hit.dx, 0, hit.dz).normalize();
    const forward = new V(Math.cos(actor.mesh.rotation.y), 0, -Math.sin(actor.mesh.rotation.y));
    const right = V.Cross(forward, up);
    const standing = world(root);
    const local = root.parent.computeWorldMatrix(true).clone().invert();
    const light = hit.speed < 2.8;
    if (hit !== event) {
      event = hit;
      base = origin.y;
      tick = 0;
      body = light ? null : skeleton(nodes, hit);
    }
    const balance = smooth(age / 0.22) * (1 - smooth((age - 0.35) / 0.95));
    const rise = smooth((age - hit.duration + 2.1) / 1.15);
    const stand = smooth((age - hit.duration + 0.95) / 0.95);
    const brace = light ? balance : rise * (1 - stand);
    const weight = light ? 0 : 1 - rise;
    const current = body?.particles;
    if (weight > 0) {
      const center = current.Pelvis.p;
      const boxes = [...barriers, ...vehicles].filter(
        (b) => Math.abs(b.x - center.x) < b.half + 3 && Math.abs(b.z - center.z) < b.half + 3
      );
      const target = Math.min(Math.round(age / step), 270);
      while (tick < target) {
        body.advance(ground, boxes);
        tick++;
      }
    }
    const scale = actor.mesh.scaling.y;
    const goal = standing.add(dir.scale(light ? balance * hit.speed * 0.15 : 0));
    goal.y -= brace * (light ? 0.12 : 0.61) * scale;
    if (!light) {
      const landing = current.Pelvis.p;
      const reset = smooth((age - hit.duration + 1.28) / 1.28);
      goal.x = landing.x + (goal.x - landing.x) * reset;
      goal.z = landing.z + (goal.z - landing.z) * reset;
      goal.y += ground(goal.x, goal.z) - origin.y;
      goal.y = landing.y + (goal.y - landing.y) * rise;
    }
    root.position.copyFrom(V.TransformCoordinates(goal, local));
    const spine = world(nodes.Neck).subtract(goal);
    const tilt = light ? dir.scale(-0.22 * brace) : forward.scale(2.15 * brace * brace);
    const axis = spine.normalize().add(tilt);
    if (weight) axis.copyFrom(V.Lerp(axis, current.Neck.p.subtract(current.Pelvis.p).normalize(), weight));
    aim(root, nodes.Neck, axis);
    for (const [i, side] of sides.entries()) {
      const sign = i ? 1 : -1;
      for (const [a, b, c] of limbs) {
        const start = nodes[side + a],
          mid = nodes[side + b],
          end = nodes[side + c];
        const leg = a === 'Thigh';
        const A = world(start),
          B = world(mid),
          C = world(end);
        const l = V.Distance(A, B),
          r = V.Distance(B, C);
        const reach = goal
          .add(right.scale(sign * (leg ? 0.16 : 0.32) * scale))
          .addInPlace(forward.scale((leg ? sign * 0.19 : 0.58) * scale));
        reach.y = ground(reach.x, reach.z) + (leg ? 0.11 : 0.045) * scale;
        if (light && !leg) reach.copyFrom(A.add(right.scale(sign * 0.53)).addInPlace(forward.scale(0.28)));
        const tip = V.Lerp(C, reach, brace);
        const bend = V.Lerp(
          B,
          A.add(forward.scale(leg ? 0.54 : -0.22)).addInPlace(right.scale(sign * 0.15)),
          brace
        );
        if (weight) {
          tip.copyFrom(V.Lerp(tip, current[side + c].p, weight));
          bend.copyFrom(V.Lerp(bend, current[side + b].p, weight));
        }
        // The standing ankle follows the pelvis during a crouch. Keep both
        // joints above the rendered surface when blending out of the fall.
        if (leg) tip.y = Math.max(tip.y, ground(tip.x, tip.z) + 0.104 * scale);
        const ray = tip.subtract(A);
        const d = Math.max(Math.abs(l - r) + 0.001, Math.min(l + r - 0.0001, ray.length()));
        ray.normalize();
        const pole = bend.subtract(A);
        pole.subtractInPlace(ray.scale(V.Dot(pole, ray))).normalize();
        const along = (l * l - r * r + d * d) / (2 * d);
        aim(start, mid, ray.scale(along).add(pole.scale(Math.sqrt(Math.max(0, l * l - along * along)))));
        aim(mid, end, tip.subtract(world(mid)));
        if (leg) {
          const toe = nodes[side + 'Toe0'];
          const point = world(toe),
            ankle = world(end);
          const floor = ground(point.x, point.z) + 0.012 * scale;
          if (point.y < floor) {
            const horizontal = point.subtract(ankle);
            horizontal.y = 0;
            const length = V.Distance(point, ankle);
            const drop = Math.max(-0.8 * length, Math.min(0.8 * length, floor - ankle.y));
            horizontal.normalize().scaleInPlace(Math.sqrt(length * length - drop * drop));
            horizontal.y = drop;
            aim(end, toe, horizontal);
          }
        }
      }
    }
  };
}
