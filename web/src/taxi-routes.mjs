import { carBlocked } from './car-collision.mjs';
import { createFootPhysics } from './foot-physics.mjs';
import { vehicleBody } from './vehicle-contact.mjs';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Work back from the legal GPS approach. Sample every two metres even if
// the network stores a whole block as a single segment.
function* approaches(points) {
  let next = 0,
    travelled = 0;
  for (let i = points.length - 1; i > 0 && next <= 26; i--) {
    const a = points[i - 1],
      b = points[i],
      len = distance(a, b);
    if (!len) continue;
    const dx = (b.x - a.x) / len,
      dy = (b.y - a.y) / len;
    while (next <= 26 && next <= travelled + len) {
      const back = next - travelled;
      yield { x: b.x - dx * back, y: b.y - dy * back, dx, dy };
      next += 2;
    }
    travelled += len;
  }
}

export function createTaxiRoutes({ ground, places, route, parked = [] }) {
  // The raw parking export has no model identifier. Reserve the envelope
  // of the longest procedural vehicle, even at bays filtered by rendering.
  const vehicles = parked.map(([x, y, , heading]) => vehicleBody(x, y, heading, 'pickup'));
  const taxi = vehicleBody(0, 0, 0, 'sedan');
  const nearby = [];
  const foot = createFootPhysics({ ground, obstacles: () => nearby });

  function stop(from, place, path = route(from, place, 'car')) {
    if (!path || path.distance < 24) return null;
    nearby.length = 0;
    for (const body of vehicles) if (distance(place, body) < 45) nearby.push(body);
    for (const { x, y, dx, dy } of approaches(path.points)) {
      const heading = Math.atan2(dy, dx);
      // Solano's one-way approach to the beach only has a left sidewalk.
      for (const side of place.id === 'playa' ? [1, -1] : [1]) {
        const at = (along, across) => ({
          x: x + dx * along + dy * side * across,
          y: y + dy * along - dx * side * across,
        });
        for (const offset of [2.25, 3, 3.75, 1.5]) {
          const p = at(0, offset);
          if (distance(p, place) > 30 || !Number.isFinite(ground.roadAt(p.x, p.y))) continue;
          // Keep room for a straight approach and departure on either
          // side of the stop, not just an isolated rectangle in a gap.
          let clear = true;
          for (let t = -4; t <= 4; t += 0.5) {
            const q = at(t, offset);
            if (
              !Number.isFinite(ground.roadAt(q.x, q.y)) ||
              carBlocked(ground, q.x, q.y, heading, nearby, taxi)
            ) {
              clear = false;
              break;
            }
          }
          if (!clear) continue;
          // Sweep the passenger's passage to the rear door. Test the whole
          // capsule against terrain, walls and parked cars, including curbs.
          let previous;
          for (let i = 0; i <= 22; i++) {
            const step = 1.25 + i * 0.15;
            const curb = at(-0.6, offset + step);
            const z = foot.floorAt(curb.x, curb.y);
            if (!foot.canStand(curb.x, curb.y) || (i && Math.abs(z - previous) > 0.24)) break;
            previous = z;
            if (step < 2.5 || !Number.isFinite(ground.sidewalkAt(curb.x, curb.y))) continue;
            const gps = route(from, p, 'car');
            if (!gps || distance(p, gps.points.at(-1)) > 4.5 || gps.distance < 24) break;
            return { stop: { ...p, name: place.name, curb, heading }, distance: gps.distance };
          }
        }
      }
    }
    return null;
  }

  function makeJob(origin, pickup, target) {
    const last = stop(pickup, target);
    if (!last || last.distance < 75) return null;
    // A valid arrival on a one-way dead end can strand the next fare.
    if (!route(last.stop, pickup, 'car')) return null;
    return { origin: { x: origin.x, y: origin.y }, pickup, dropoff: last.stop, distance: last.distance };
  }

  const destinations = [...places].sort((a, b) => Number(b.id === 'playa') - Number(a.id === 'playa'));
  function choose(from, index = 0) {
    const pickups = places
      .map((place) => ({ place, path: route(from, place, 'car') }))
      .filter((p) => p.path && p.path.distance >= 24)
      .sort((a, b) => Math.abs(a.path.distance - 70) - Math.abs(b.path.distance - 70));
    for (const { place, path } of pickups) {
      const first = stop(from, place, path);
      if (!first) continue;
      for (let i = 0; i < destinations.length; i++) {
        const target = destinations[(index * 7 + i) % destinations.length];
        if (target === place || distance(target, from) < 30) continue;
        const job = makeJob(from, first.stop, target);
        if (job) return job;
      }
    }
    return null;
  }

  // Resolve against current geometry rather than accepting saved poses.
  // The approach determines which side of a two-way street is reachable.
  choose.restore = (pickupName, dropoffName, origin) => {
    const pickup = places.find((p) => p.name === pickupName);
    const target = places.find((p) => p.name === dropoffName);
    if (!pickup || !target || pickup === target) return null;
    const origins = origin ? [origin] : places;
    for (const from of origins) {
      if (!Number.isFinite(from.x) || !Number.isFinite(from.y)) continue;
      const first = stop(from, pickup);
      if (!first) continue;
      const job = makeJob(from, first.stop, target);
      if (job) return job;
    }
    return null;
  };
  return choose;
}
