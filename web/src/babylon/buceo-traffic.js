import { riveraBuses } from './cutcsa.js';
import { pereyraNetwork } from '../pereyra-network.mjs';
// Seeding is specific to the full-map experiment. Following, turns, lights,
// collision response and wheel poses stay in the game's Traffic controller.
import { Traffic } from '../traffic.js';
import { Fleet as MovingFleet } from './fleet.js';
import { CAR_COLORS } from '../cars.js';

import { vehicleContact } from '../vehicle-contact.mjs';
import { wheelPose } from '../wheel-contact.js';
import { profiles } from './profiles.js';

export const vehiclesByLoad = profiles.map((p) => p.cars);
export const peopleByLoad = profiles.map((p) => p.people);

// Crossing guards in Traffic cover connected lanes. Some adjacent GIS
// endpoints belong to different nodes, though, so the dense trial benefits
// from a final rectangle reservation at the point of committing each pose.
// Earlier cars already own their new space. Later cars still own their old
// space. These paired tests let any rejected driver keep its last safe pose.
class BuceoTraffic extends Traffic {
  update(dt, time, eye) {
    // The six-metre broad phase reads every pair. Keep the hot coordinate
    // contiguous, without rounding, in the same order as the active fleet.
    if (!this.reservedX || this.reservedX.length < this.cars.length)
      this.reservedX = new Float64Array(this.cars.length);
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const previous = (car.previous ??= {});
      previous.index = i;
      previous.x = car.body.x;
      // Buses commit outside BuceoFleet, so always inspect their live body.
      this.reservedX[i] = car.bus ? NaN : previous.x;
      previous.y = car.body.y;
      previous.heading = car.body.heading;
      previous.edge = car.edge;
      previous.forward = car.forward;
      previous.s = car.s;
      previous.distance = car.distance ?? 0;
    }
    super.update(dt, time, eye);
  }
}

class BuceoFleet extends MovingFleet {
  setPose(id, x, y, z, heading, eye, pitch, roll, distance, steering) {
    const car = this.drivers[id];
    const { cars, reservedX } = this.traffic;
    for (let i = 0; i < cars.length; i++) {
      if (Math.abs(reservedX[i] - x) > 6) continue;
      const other = cars[i];
      if (other === car || Math.abs(other.body.x - x) > 6 || Math.abs(other.body.y - y) > 6) continue;
      if (!vehicleContact(x, y, heading, other.body, car.body)) continue;
      const prev = car.previous;
      car.s = prev.s;
      car.v = 0;
      car.edge = prev.edge;
      car.forward = prev.forward;
      car.distance = distance = prev.distance;
      car.body.x = x = prev.x;
      car.body.y = y = prev.y;
      car.body.heading = car.heading = heading = prev.heading;
      ({ z, pitch, roll } = wheelPose(this.traffic.ground, x, y, heading, this.axles));
      steering = 0;
      break;
    }
    // Publish only the final position, including a rejected move.
    reservedX[car.previous.index] = x;
    super.setPose(id, x, y, z, heading, eye, pitch, roll, distance, steering);
    if (car.lampPose) this.pose.copyToArray(car.lampPose);
  }
}

export function buceoTraffic(network, models, signals, ground, stops = []) {
  // Traffic normally caps the population at one car per usable direction.
  // Larger scenes need multiple longitudinal slots on the longer roads.
  const traffic = new BuceoTraffic(pereyraNetwork(network), models, signals, 0, ground, [], false);
  const candidates = [],
    corridor = [];
  let seed = 108;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (const { edge, forward } of traffic.graph.routes) {
    const { length, rules, a, b } = edge;
    if (length < 26) continue;
    const name = rules.name || '';
    const near = (node, x, y) => Math.hypot(node.x - x, node.y - y) < 1;
    const start = near(a, -97.92, 201.6),
      end = near(b, -97.92, 201.6);
    const verdi = near(a, -34.42, 116.59);
    // Stagger initial arrivals near the start and the turn on Solano.
    // The filmed run and free driving use identical active contacts.
    if (start || end || verdi || near(b, -34.42, 116.59)) {
      let along = 0.5;
      if (name === 'AV GRAL RIVERA') along = forward ? 0.69 : 0.18;
      else if (start && b.y < a.y) along = forward ? 0.9 : 0.29;
      else if (verdi && !forward) along = name === 'VERDI' ? 0.21 : 0.75;
      corridor.push({ edge, forward, s: along * length });
      continue;
    }
    // Stagger starts away from junctions. Visiting each direction before
    // adding cars to an occupied lane spreads even the smallest population.
    const slots = Math.max(1, Math.floor((length - 10) / 22));
    const center = Math.floor(slots / 2);
    for (let k = 0; k < slots; k++) {
      const station = (center + k) % slots;
      const s = 5 + ((station + 0.5) * (length - 10)) / slots;
      candidates.push({ edge, forward, s, rank: k + random() });
    }
  }
  candidates.sort((a, b) => a.rank - b.rank);
  const names = Object.keys(models).sort();
  // Reserve a few extra separated starts if a free-roaming player occupies
  // a candidate when the density changes.
  const capacity = Math.max(...vehiclesByLoad) + 5;
  traffic.cars = corridor
    .concat(candidates)
    .slice(0, capacity)
    .map(({ edge, forward, s }, i) => ({
      edge,
      forward,
      s,
      model: names[i % names.length],
      v: edge.speed,
      heading: null,
    }));
  if (traffic.cars.length < capacity) throw Error('Insufficient directed lane capacity in Buceo');
  traffic.buses = riveraBuses(traffic, stops);
  for (const name of names) {
    const mine = traffic.cars.filter((c) => c.model === name);
    const fleet = new BuceoFleet(
      models[name],
      mine.map((_, k) => CAR_COLORS[(k * 3 + name.length) % CAR_COLORS.length])
    );
    fleet.traffic = traffic;
    fleet.drivers = mine;
    traffic.fleets.set(name, fleet);
    mine.forEach((car, slot) => Object.assign(car, { fleet, slot }));
  }
  return traffic;
}
