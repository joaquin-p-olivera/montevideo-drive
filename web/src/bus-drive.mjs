import { nearbyVehicles, vehicleContact } from './vehicle-contact.mjs';
import { pointAt } from './traffic.js';

// Paired outward and return signs. The two streets meet in local east/north metres.
export const services = [
  ['60', 'PORTONES'],
  ['60', 'PZA INDEPENDENCIA'],
  ['141', '8 DE OCTUBRE'],
  ['141', 'CIUDADELA'],
  ['142', 'PTA GORDA'],
  ['142', 'PZA INDEPENDENCIA'],
  ['144', 'CRIO NORTE'],
  ['144', 'CIUDADELA'],
];
export function approach(index) {
  const [line] = services[index];
  const turn = line === '141' || line === '144';
  return turn ? (index % 2 ? 'Solano López → Rivera' : 'Rivera → Solano López') : 'Rivera';
}
const torino = { limit: 100 / 3.6, wheelbase: 5.69, rearOffset: 2.03 };
const byd = { limit: 120 / 3.6, wheelbase: 6, rearOffset: 3 };
const radius = 0.514;
const gears = [5.72, 3.29, 2.04, 1.34, 1, 0.64],
  finalDrive = 5.86;
const move = (value, target, rate) => value + Math.max(-rate, Math.min(rate, target - value));
export function transmission(model) {
  if (model === 'electric')
    return {
      electric: true,
      rpm: 0,
      load: 0,
      regen: 0,
      power: 0,
      steer: 0,
      brake: 0,
      pitch: 0,
      roll: 0,
      reverseTime: 0,
    };
  return { gear: 0, rpm: 660, load: 0, shift: 0, steer: 0, brake: 0, pitch: 0, roll: 0, reverseTime: 0 };
}
function blocked(bus, world, x, y, a, vehicles) {
  const { ground } = world;
  if (ground.staticContact?.(x, y, a, bus.body)) return true;
  for (const other of vehicles)
    if (other !== bus.body && vehicleContact(x, y, a, other, bus.body)) return true;
  const c = Math.cos(a),
    s = Math.sin(a);
  // Sample both flanks and the centre at one metre intervals.
  for (let i = -6; i <= 6; i++)
    for (let j = -1; j <= 1; j++) {
      const u = x + ((bus.body.half * i) / 6) * c - bus.body.width * j * s,
        v = y + ((bus.body.half * i) / 6) * s + bus.body.width * j * c;
      if (Math.abs(u) > 1350 || Math.abs(v) > 1350 || ground.roofAt(u, v) > 0 || ground.heightAt(u, v) < -0.2)
        return true;
    }
  return false;
}
function align(bus, ground) {
  const { wheelbase, rearOffset } = bus.transmission.electric ? byd : torino;
  const frontOffset = wheelbase - rearOffset;
  const { x, y, heading: a } = bus.body,
    c = Math.cos(a),
    s = Math.sin(a);
  const front = ground.heightAt(x + frontOffset * c, y + frontOffset * s),
    rear = ground.heightAt(x - rearOffset * c, y - rearOffset * s);
  bus.heading = a;
  bus.mesh.position.set(x, rear + ((front - rear) * rearOffset) / wheelbase + 0.02, -y);
  const t = bus.transmission;
  bus.mesh.rotation.set(t.roll, a, Math.atan2(front - rear, wheelbase) + t.pitch, 'YZX');
}
// The display can change in motion. Only an explicit request at rest moves
// the vehicle to a clear lane on the inbound side of the intersection.
export function positionService(bus, world) {
  if (Math.abs(bus.v) > 0.05) return 'Detenete para iniciar el servicio';
  const index = bus.service;
  const [line] = services[index];
  const north = (line === '141' || line === '144') && index % 2 === 1,
    east = !north && index % 2 === 1;
  const edge = world.graph.edges.find((e) => {
    const far =
      Math.hypot(e.a.x + 97.92, e.a.y - 201.6) < 1
        ? e.b
        : Math.hypot(e.b.x + 97.92, e.b.y - 201.6) < 1
          ? e.a
          : null;
    return (
      far &&
      (north
        ? e.rules.name.includes('SOLANO LOPEZ') && far.y > 202
        : e.rules.name === 'AV GRAL RIVERA' && (east ? far.x > 0 : far.x < -100))
    );
  });
  if (!edge) return 'Acceso no disponible';
  const forward = Math.hypot(edge.b.x + 97.92, edge.b.y - 201.6) < 1;
  for (let gap = Math.min(edge.length - 10, 94); gap > 24; gap -= 3) {
    const p = pointAt(edge, edge.length - gap, forward);
    const lateral = edge.lane || 2.4;
    const x = p.x + lateral * p.dy,
      y = p.y - lateral * p.dx,
      a = Math.atan2(p.dy, p.dx);
    if (blocked(bus, world, x, y, a, world.vehicles)) continue;
    Object.assign(bus.body, { x, y, heading: a });
    bus.v = 0;
    bus.transmission = transmission(bus.model);
    align(bus, world.ground);
    return '';
  }
  return 'Acceso ocupado';
}
function dieselPull(t, speed, gas, reverse, h, mass) {
  const ratio = (reverse ? 5.4 : gears[t.gear]) * finalDrive;
  const locked = (speed * ratio * 30) / (Math.PI * radius);
  t.shift = Math.max(0, t.shift - h);
  if (!t.shift && !reverse) {
    const old = t.gear;
    if (locked > 2110 && old < gears.length - 1) t.gear++;
    else if (locked < 995 && old > 0) t.gear--;
    if (old !== t.gear) t.shift = 0.38;
  }
  const clutch = Math.max(0, 1 - t.shift / 0.3);
  t.load = move(t.load, gas ? clutch : 0, h * 3.8);
  const demand = Math.min(2430, Math.max(660 + 500 * t.load, locked));
  t.rpm += (demand - t.rpm) * (1 - Math.exp(-h * 6));
  const torque = 920 * Math.max(0.48, 1 - ((t.rpm - 1430) / 1450) ** 2);
  const pull = Math.min(1.73, (torque * ratio * 0.88) / (mass * radius)) * t.load * (reverse ? -1 : 1);
  return pull;
}

// Estimated combined axle output. Limit force at launch, power above base
// speed, then roll off torque into the governor instead of shifting gears.
function electricPull(t, speed, gas, reverse, h, mass) {
  const limit = reverse ? 4.4 : byd.limit;
  const demand = gas ? Math.min(1, Math.max(0, (limit - speed) / 1.8 + (reverse ? 0 : 0.8))) : 0;
  t.load = move(t.load, demand, h * (gas ? 1.95 : 6));
  const force = Math.min(26000, 230000 / Math.max(1, speed)) * t.load;
  // Lift-off regeneration fades at walking speed. The brake pedal blends
  // additional recovery with friction braking, including a full stop.
  const recovery = gas ? 0 : Math.min(1, speed / 2.2) * (0.43 + 0.95 * t.brake);
  t.regen = move(t.regen, Math.min(recovery, 115000 / (mass * Math.max(speed, 1))), h * 4);
  t.power = ((force - t.regen * mass) * speed) / 1000;
  t.rpm = (speed * 9.7 * 30) / (Math.PI * 0.48);
  return ((reverse ? -1 : 1) * force) / mass;
}

export function driveBus(bus, world, dt, keys) {
  const { wheelbase, rearOffset } = bus.transmission.electric ? byd : torino;
  const t = bus.transmission;
  const forward = keys.has('KeyW') || keys.has('ArrowUp'),
    back = keys.has('KeyS') || keys.has('ArrowDown');
  const steer =
    Number(keys.has('KeyA') || keys.has('ArrowLeft')) - Number(keys.has('KeyD') || keys.has('ArrowRight'));
  const nearby = nearbyVehicles(world.vehicles, bus.body.x, bus.body.y, Math.abs(bus.v) * dt + 2, bus.body);
  const steps = Math.ceil(dt * 120);
  for (let i = 0; i < steps; i++) {
    const h = dt / steps,
      { x, y, heading: a } = bus.body;
    const v = bus.v,
      speed = Math.abs(v);
    const c = Math.cos(a),
      s = Math.sin(a);
    t.reverseTime = back && !forward && v <= 0.05 ? t.reverseTime + h : 0;
    const reverse = t.reverseTime > 0.45;
    const braking =
      keys.has('Space') || (back && !reverse && v >= 0) || (forward && v < -0.05) || (back && forward);
    const gas = !braking && (forward || reverse);
    t.steer = move(t.steer, (steer * 0.76) / (1 + 0.006 * speed * speed), h * (steer ? 0.95 : 1.32));
    // Build pedal pressure in about 180 ms, keeping the existing air release rate.
    t.brake = move(t.brake, Number(braking), h * (braking ? 5.5 : 4.5));
    const pull = t.electric
      ? electricPull(t, speed, gas, reverse || (!gas && v < 0), h, bus.body.mass)
      : dieselPull(t, speed, gas, reverse, h, bus.body.mass);
    const grade =
      (world.ground.heightAt(x + 3 * c, y + 3 * s) - world.ground.heightAt(x - 3 * c, y - 3 * s)) / 6;
    const pedal = t.brake * (keys.has('Space') ? 6.7 : 4.85);
    const retardation = t.electric ? Math.max(pedal, t.regen) : pedal + (!gas ? 0.245 : 0);
    const resist = 0.112 + 0.00021 * v * v + retardation;
    const next = move(v + (pull - 9.81 * grade) * h, 0, h * resist);
    // Hold the electric bus on an incline until torque overcomes gravity.
    const hold = speed < 0.05 && (!gas || (t.electric && (reverse ? next > 0 : next < 0)));
    const vel = hold ? 0 : Math.min(t.electric ? byd.limit : torino.limit, Math.max(-4.4, next));
    const ds = vel * h;
    // Bicycle model referenced to the rear axle. Translate the body origin around it.
    const turn = (ds * Math.tan(t.steer)) / wheelbase;
    const b = a + turn;
    const nx = x + ds * Math.cos(a + turn / 2) + rearOffset * (Math.cos(b) - c);
    const ny = y + ds * Math.sin(a + turn / 2) + rearOffset * (Math.sin(b) - s);
    if (ds && blocked(bus, world, nx, ny, b, nearby)) {
      bus.v = 0;
      t.load = 0;
    } else {
      Object.assign(bus.body, { x: nx, y: ny, heading: b });
      bus.v = vel;
      bus.distance = (bus.distance ?? 0) + ds;
    }
    t.pitch += (Math.max(-0.023, Math.min(0.015, ((vel - v) / h) * 0.005)) - t.pitch) * h * 5;
    t.roll += ((-0.009 * vel * turn) / h - t.roll) * h * 4;
    bus.braking = braking || bus.v === 0 || t.regen > 0.7;
    if (t.electric && bus.v === 0) t.power = t.rpm = 0;
  }
  align(bus, world.ground);
}
