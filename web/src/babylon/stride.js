import { pivotSeconds } from '../sidewalk-behavior.mjs';
import { Quaternion as Q, Vector3 as V } from '@babylonjs/core';
import { gaitDistance } from '../walk-cycle.mjs';

const clamp = (x, limit = 1) => Math.max(-limit, Math.min(limit, x));
const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const pos = (n) => n.computeWorldMatrix(true).getTranslation();
// Forcing a descendant updates its entire parent chain in Babylon. Read
// ancestors only within that pose, before the next joint rotation.
const current = (n) => n.getWorldMatrix().getTranslation();
const up = V.Up(),
  pitch = V.Forward(),
  yaw = V.Right();

// Cadence, forward inclination, shoulder swing and lateral weight transfer.
// Profiles affect the presentation only. GE still owns speed and position.
const styles = {
  measured: [1.075, 0.096, 0.63, 0.027],
  relaxed: [0.978, 0.012, 1.19, 0.032],
  brisk: [1.026, 0.054, 1.07, 0.019],
  steady: [1, 0.027, 0.9, 0.022],
};
export function profile(entry, walker) {
  if (Object.hasOwn(styles, walker.gait)) return walker.gait;
  if (walker.mood === 'hurried') return 'brisk';
  if (walker.mood === 'tired') return 'measured';
  if (walker.mood === 'calm') return 'relaxed';
  if (entry?.role === 'Mayor') return 'measured';
  if (entry?.speed >= 1.36) return 'brisk';
  if (entry?.speed <= 1.24) return 'relaxed';
  return 'steady';
}

// Look one segment ahead without advancing the simulation's route cursor.
export function upcoming(p) {
  if (!p.path?.pts || p.social || p.escape || p.pause > 0) return 0;
  const { pts, lengths } = p.path;
  const i = p.segment ?? 1;
  const k = p.dir > 0 ? i : i - 1;
  const j = k + p.dir;
  if (!pts[j] || !pts[k] || !pts[k - p.dir]) return 0;
  const distance = Math.abs(lengths[k] - p.s);
  if (distance > 0.86) return 0;
  const bearing = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  return (
    clamp(wrap(bearing(pts[k], pts[j]) - bearing(pts[k - p.dir], pts[k])), 0.9) * ease(1 - distance / 0.86)
  );
}

function aim(node, tip, dir) {
  const end = pos(tip);
  const inv = node.parent.getWorldMatrix().clone().invert();
  const from = V.TransformNormal(end.subtract(current(node)), inv).normalize();
  const to = V.TransformNormal(dir, inv).normalize();
  const q = node.rotationQuaternion;
  q.copyFrom(Q.FromUnitVectorsToRef(from, to, Q.Identity()).multiply(q));
}

// Solve in world metres. Preserve the animated knee pole, including during
// weight transfer, and compensate the ankle for the two parent rotations.
function solve(leg, target, toeDir, forward) {
  const { hip, knee, ankle, toe } = leg;
  const c = pos(ankle),
    b = current(knee),
    a = current(hip);
  const u = V.Distance(a, b),
    v = V.Distance(b, c);
  const axis = target.subtract(a);
  const d = Math.min(u + v - 0.0001, Math.max(Math.abs(u - v) + 0.0001, axis.length()));
  axis.normalize();
  const pole = b.subtract(a).add(forward.scale(0.062));
  const bend = pole.subtract(axis.scale(V.Dot(pole, axis))).normalize();
  const along = (u * u - v * v + d * d) / (2 * d);
  aim(hip, knee, axis.scale(along).add(bend.scale(Math.sqrt(Math.max(0, u * u - along * along)))));
  aim(knee, ankle, target.subtract(pos(knee)));
  aim(ankle, toe, toeDir);
}

export function strideController(actor) {
  const nodes = new Map(actor.assets.transformNodes.map((n) => [n.name, n]));
  const joint = (name) => nodes.get('Bip01 ' + name);
  const mesh = actor.mesh;
  const pelvis = joint('Pelvis');
  const legs = ['L', 'R'].map((side) => {
    const ankle = joint(side + ' Foot'),
      toe = joint(side + ' Toe0');
    return {
      hip: joint(side + ' Thigh'),
      knee: joint(side + ' Calf'),
      ankle,
      toe,
      sole: pos(toe).y,
      heel: pos(ankle).y,
    };
  });
  const twist = (name, axis, angle) =>
    joint(name).rotationQuaternion.multiplyInPlace(Q.RotationAxis(axis, angle));
  let last, identity, previousYaw, speed, blend, run, heading, previousDistance, accel, bodyY;
  const frame = {};
  let catchFoot;
  let attention = 0,
    runOffset = 0;
  return function move(t, idle, changed, p, reaction, sample, lead = upcoming(p)) {
    const dt = t - last;
    const distance = gaitDistance(p),
      direction = mesh.rotation.y;
    const reset =
      changed ||
      p !== identity ||
      last === undefined ||
      dt < 0 ||
      dt > 0.32 ||
      Math.abs(distance - previousDistance) > 0.95;
    const player = p.playerPose;
    const urban = p.walkSpeed !== undefined;
    const pivot = p.pivot ? 1 - p.pivot / pivotSeconds : 0;
    const transfer = Math.sin(2 * Math.PI * pivot);
    const style = profile(actor.entry, p);
    const [cadence, lean, arms, shift] = styles[style];
    if (reset) {
      runOffset = 0;
      speed = idle ? 0 : (p.walkSpeed ?? p.speed ?? 1.3);
      blend = idle ? 0 : 1;
      run = p.run ?? 0;
      heading = direction;
      accel = 0;
      bodyY = mesh.position.y;
      for (const leg of legs) leg.pin = null;
    } else if (dt > 0) {
      bodyY += (mesh.position.y - bodyY) * (1 - Math.exp(-dt * 13));
      const velocity = Math.abs(distance - previousDistance) / dt;
      const goal = Math.min(1, velocity / 0.84);
      const rate = 1 - Math.exp(-dt * 10);
      accel += (clamp((velocity - speed) * 1.7) - accel) * rate;
      speed += (velocity - speed) * rate;
      blend += (goal - blend) * rate;
      const previousRun = ease(run);
      run += ((p.run ?? 0) - run) * (1 - Math.exp(-dt * 14));
      if (!p.run && run < 0.001) run = 0;
      // Integrate only the correction to the odometer. Switching gaits must
      // not rescale all the metres walked before an escape.
      if (urban && (run || previousRun)) {
        runOffset +=
          (distance - previousDistance) * (actor.runRatio - cadence) * (previousRun + ease(run)) * 0.5;
      }
      if (player || p.pivot || p.social || p.escape || reaction?.priority) heading = direction;
      else heading += clamp(wrap(direction - heading) * (1 - Math.exp(-dt * 10)), dt * 5);
      if (Math.abs(wrap(direction - previousYaw)) > 0.42) for (const leg of legs) leg.pin = null;
    }
    last = t;
    identity = p;
    previousDistance = distance;
    previousYaw = direction;
    const turn = wrap(direction - heading);
    mesh.rotation.y = heading;
    // A stable phase per walker keeps companions in step without mirroring
    // each other. Scale in metres, not by multiplying the whole odometer.
    frame.travel = distance * cadence + (urban ? runOffset + 0.085 * Math.sin(p.phase) : 0);
    frame.standing = 1 - ease(blend);
    frame.run = ease(run);
    actor.animate(t, idle, reset, p, reaction, frame);
    if (p.social && !reaction?.encounter) {
      attention = 0;
      return;
    }
    let weight = 1 - frame.run;
    const cycle = frame.phase * Math.PI * 2;
    const swing = Math.sin(cycle) * (actor.motionKey === 'resident' ? -1 : 1);
    const walking = weight * (1 - frame.standing);
    const priority = reaction?.priority || p.escape || reaction?.hit;
    const glance = urban ? 0.105 * Math.sin(1.32 * t + p.phase) * Math.sin(0.59 * t + p.phase) : 0;
    const look = clamp(lead + turn + glance - (p.dir ?? 1) * 0.85 * Math.sin(Math.PI * pivot), 0.95);
    if (priority) attention = 0;
    else if (reset || !urban) attention = look;
    else attention += (look - attention) * (1 - Math.exp(-dt * 9));
    if (urban && !priority) {
      const lag = Math.sin(cycle - 0.52) * walking * arms;
      twist('Spine2', yaw, -0.054 * lag);
      twist('Head', yaw, 0.03 * lag);
      twist('Spine1', pitch, 0.012 * Math.sin(t * 2.6 + p.phase) * frame.standing);
    }
    twist('Head', yaw, attention * 0.48);
    twist('Neck', yaw, attention * 0.23);
    twist('Spine2', yaw, attention * 0.18);
    twist('Spine1', pitch, (lean * (0.55 + 0.45 * blend) + 0.061 * accel) * weight);
    twist('Spine2', pitch, lean * 0.55 * weight);
    twist('Head', pitch, -lean * 0.8 * weight);
    twist('Spine1', up, 0.055 * attention + 0.023 * swing * walking);
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? 1 : -1;
      twist(side + ' Clavicle', yaw, 0.063 * walking * arms * s * swing);
      twist(side + ' Forearm', pitch, -0.075 * walking * arms * (1 + s * swing));
    }
    const encounter = reaction?.encounter;
    if (encounter) {
      const { brush, shock, pushX, pushY } = encounter;
      const away = pushX * Math.cos(heading) - pushY * Math.sin(heading);
      const lateral = pushY * Math.cos(heading) + pushX * Math.sin(heading);
      twist('Spine1', up, -0.14 * brush - 0.11 * lateral * shock);
      twist('Spine2', yaw, 0.32 * brush);
      twist('Spine1', pitch, (0.24 * away + 0.14) * shock);
      twist('Head', up, 0.09 * brush);
      for (const side of ['L', 'R']) {
        const sign = side === 'L' ? 1 : -1;
        const tuck = Math.max(0, -sign * brush);
        twist(side + ' UpperArm', up, sign * (0.23 * tuck - 0.52 * shock));
        twist(side + ' UpperArm', pitch, 0.26 * tuck - 0.48 * shock);
        twist(side + ' Forearm', pitch, -0.48 * tuck - 0.75 * shock);
      }
    }
    if (player) {
      // F08 pivots over the supporting leg. The free arm balances the
      // stop, both elbows fold to protect the torso on actual contact.
      if (reset || (!player.brake && !player.plant)) catchFoot = null;
      else if (!catchFoot) {
        const feet = pos(legs[0].ankle).subtract(pos(legs[1].ankle));
        catchFoot = feet.x * Math.cos(heading) - feet.z * Math.sin(heading) < 0 ? legs[0] : legs[1];
      }
      const balance = player.brake + Math.abs(player.bank) * 1.7;
      const recoil = player.brace;
      for (const side of ['L', 'R']) {
        const sign = side === 'L' ? 1 : -1;
        const tuck = Math.max(0, player.brush * sign);
        twist(side + ' UpperArm', up, sign * (-0.18 * balance + 0.13 * tuck - 0.14 * recoil));
        twist(side + ' UpperArm', pitch, -0.62 * recoil + 0.24 * tuck);
        twist(side + ' Forearm', pitch, -0.97 * recoil - 0.31 * tuck - 0.16 * balance);
      }
      // Eyes acquire the target before the slower head and shoulder turn.
      for (const eye of ['LEye', 'REye']) {
        const q = joint(eye).rotationQuaternion;
        q.copyFrom(Q.RotationAxis(yaw, 0.2 * player.look).multiply(q));
      }
      twist('Spine2', yaw, -0.36 * player.brush);
      twist('Neck', yaw, 0.13 * player.brush);
      twist('Head', pitch, 0.1 * recoil);
      twist('Spine1', pitch, player.lean * 0.64);
      twist('Spine2', pitch, player.lean * 0.36);
      twist('Head', pitch, -player.lean * 0.56);
      twist('Spine1', up, player.bank);
      twist('Head', up, -player.bank * 0.55);
      // Keep solving the two contacts through the grounded run. The
      // authored swing clearance survives; airborne poses have no sample.
      weight = 1;
    }
    if (weight < 0.005 || !sample) return;
    const scale = mesh.scaling.y;
    const forward = new V(Math.cos(heading), 0, -Math.sin(heading));
    const right = V.Cross(forward, up);
    const floor = mesh.position.y;
    function height(point) {
      const h = sample(point.x, point.z);
      return Number.isFinite(h) && Math.abs(h - floor) < 0.225 ? h : floor;
    }
    const sway = walking * shift * Math.cos(cycle) * (actor.motionKey === 'resident' ? -1 : 1);
    const offset = right.scale(sway + 0.034 * transfer * scale + (player?.shift ?? 0));
    let lower = 0;
    for (const leg of legs) {
      const b = pos(leg.toe),
        a = current(leg.ankle);
      const toeDir = b.subtract(a);
      const lift = Math.max(0, b.y - floor - leg.sole * scale);
      // Two alternating steps during a half turn. The unloaded foot
      // releases its world anchor before weight moves to the other side.
      const liftSide = player ? player.step : pivot ? transfer * p.dir : 0;
      const recovery = player && catchFoot === leg ? player.brake : 0;
      const catchStep = encounter && (leg === legs[0] ? 1 : -1) * encounter.side > 0 ? encounter.shock : 0;
      const step = Math.max(catchStep, recovery, (leg === legs[0] ? -1 : 1) * liftSide, 0);
      const contact = (1 - ease((lift - 0.004) / 0.033)) * (1 - step);
      if (contact < 0.22 || run > 0.18 || Math.abs(turn) > 0.25) leg.pin = null;
      else if (!leg.pin && contact > 0.84) leg.pin = b.clone();
      const pin = leg.pin;
      const delta = pin ? pin.subtract(b) : V.Zero();
      delta.y = 0;
      const stretch = delta.length();
      if (stretch > 0.14) {
        leg.pin = null;
        delta.setAll(0);
      }
      delta.scaleInPlace(contact * weight * (urban ? 1 - ease((stretch - 0.105) / 0.035) : 1));
      const ankle = a.add(delta),
        toe = b.add(delta);
      if (catchStep) {
        const reach = right.scale(-0.16 * encounter.side * catchStep);
        ankle.addInPlace(reach);
        toe.addInPlace(reach);
      }
      if (player) {
        // Set the free foot wider through the pivot, then bring the trailing
        // foot forward underneath the hips as the braking step lands.
        const spread = (leg === legs[0] ? -1 : 1) * 0.068 * step;
        const advance = 0.058 * step + (catchFoot === leg ? 0.115 * player.plant : 0);
        const swingOffset = forward.scale(advance).add(right.scale(spread));
        toe.addInPlace(swingOffset);
        ankle.addInPlace(swingOffset);
      }
      const heelY = height(ankle),
        toeY = height(toe);
      const rise = clamp(toeY - heelY, 0.045);
      const correction = rise * weight;
      // A riser is not a steep ramp. Lift the swinging toe in advance
      // while leaving the trailing foot on its own tread.
      let support = toeY;
      if (contact < 0.8 && (walking > 0.25 || (player && frame.run > 0.25))) {
        for (const distance of [0.18, 0.085]) {
          const ahead = height(
            toe.add(forward.scale(distance * scale * (player ? 1 + 0.65 * frame.run : 1)))
          );
          if (ahead - toeY > 0.04)
            support = Math.max(
              support,
              toeY + (ahead - toeY) * (distance > 0.1 ? 0.45 : 0.84) * (1 - contact)
            );
        }
      }
      const ankleTarget = Math.max(
        heelY + leg.heel * scale,
        support + leg.sole * scale - toeDir.y - correction
      );
      const clearance = Math.max(0, Math.min(a.y - floor - leg.heel * scale, lift));
      ankle.y += (ankleTarget + clearance + (player ? 0.078 : 0.059) * scale * step - a.y) * weight;
      toeDir.y += correction;
      leg.target = ankle;
      leg.direction = toeDir;
      const hip = current(leg.hip).add(offset);
      const knee = current(leg.knee);
      const reach = V.Distance(hip.subtract(offset), knee) + V.Distance(knee, a);
      lower = Math.max(lower, V.Distance(hip, ankle) - reach);
    }
    offset.y =
      -Math.min(
        0.12,
        Math.max(lower + 0.004, floor - bodyY) + (player?.lower ?? 0) + (encounter?.shock ?? 0) * 0.07
      ) * weight;
    pelvis.position.addInPlace(
      V.TransformNormal(offset, pelvis.parent.computeWorldMatrix(true).clone().invert())
    );
    for (const leg of legs) solve(leg, leg.target, leg.direction, forward);
  };
}
