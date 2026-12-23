import { navigationNetwork } from '../navigation-network.mjs';
import { curbPolicy } from './curb-parking.js';
import { Fleet as MovingFleet } from './fleet.js';
import { CAR_COLORS } from '../cars.js';
import { wheelPose } from '../wheel-contact.js';
import { vehicleBody, vehicleContact } from '../vehicle-contact.mjs';
import { orientParked, blocksBusStop } from '../street-rules.js';
import { clearVerdiApproach } from '../road-signs.js';

// A stop or junction takes precedence over a candidate parking bay. Test
// the full width of each parked car against the paths followed by Traffic.
function laneSegments(graph) {
  const spans = [];
  for (const { edge, forward } of graph.routes) {
    for (let i = 1; i < edge.pts.length; i++) {
      const [x, y] = edge.pts[i - 1],
        [u, v] = edge.pts[i];
      const length = Math.hypot(u - x, v - y);
      if (length < 0.01) continue;
      const dx = (u - x) / length,
        dy = (v - y) / length;
      const offset = forward ? edge.lane : -edge.lane;
      spans.push({ x: x + dy * offset, y: y - dx * offset, length, dx, dy });
    }
  }
  return spans;
}

function occupiesLane(body, spans) {
  const c = Math.cos(body.heading),
    s = Math.sin(body.heading);
  for (const span of spans) {
    const x = body.x - span.x,
      y = body.y - span.y;
    const longitudinal = span.dx * x + span.dy * y;
    if (longitudinal < -3 || longitudinal > span.length + 3) continue;
    const width =
      body.width * Math.abs(c * span.dx + s * span.dy) + body.half * Math.abs(c * span.dy - s * span.dx);
    if (Math.abs(x * span.dy - y * span.dx) < width + 1.07) return true;
  }
  return false;
}

// A surveyed centre can be too close to the directed lane. Search for a
// small lateral correction, keeping every wheel and bumper on the road.
// A move must clear the same lane envelope as an untouched export car.
export function fitSpace(body, spans, roadAt) {
  if (!occupiesLane(body, spans)) return body;
  if (!roadAt) return null;
  const c = Math.cos(body.heading),
    s = Math.sin(body.heading);
  for (const offset of [0.24, -0.24, 0.48, -0.48, 0.72, -0.72]) {
    const x = body.x + s * offset,
      y = body.y - c * offset;
    const candidate = { ...body, x, y };
    if (occupiesLane(candidate, spans)) continue;
    let clear = true;
    for (const a of [-body.half, 0, body.half]) {
      for (const b of [-body.width, body.width]) {
        if (!Number.isFinite(roadAt(x + c * a + s * b, y + s * a - c * b))) clear = false;
      }
    }
    if (clear) return candidate;
  }
  return null;
}

export function parking(props, graph, models, ground) {
  const spans = laneSegments(graph);
  // Read the reviewed direction snapshot only for matching static bays.
  // Do not modify the traffic graph or the raw municipal data.
  const streets = navigationNetwork(props.network);
  const allowed = curbPolicy(streets);
  const bodies = [],
    groups = new Map();
  const names = Object.keys(models).sort();
  for (const name of names) groups.set(name, { spaces: [] });
  for (const [i, row] of orientParked(props.cars, streets).entries()) {
    const [px, py, z, heading, color] = row;
    const name = names[(i * 7 + color) % names.length];
    const body = fitSpace(vehicleBody(px, py, heading, name), spans, ground.roadAt);
    if (!body || !allowed(body, bodies, ground.roadAt)) continue;
    const { x, y } = body;
    const spot = [x, y, z, heading];
    if (!clearVerdiApproach(spot) || blocksBusStop(spot, props.stops)) continue;
    if (!clearVerdiApproach(row) || blocksBusStop(row, props.stops)) continue;
    if (Math.hypot(x + 113.43, y - 187.66) < 6) continue;
    if (graph.nodes.some((n) => (n.x - x) ** 2 + (n.y - y) ** 2 < 9 ** 2)) continue;
    if (
      bodies.some((b) => (b.x - x) ** 2 + (b.y - y) ** 2 < 6 ** 2 && vehicleContact(x, y, heading, b, body))
    )
      continue;
    bodies.push(body);
    const pose = wheelPose(ground, x, y, heading, models[name].axles);
    groups.get(name).spaces.push({ x, y, heading, ...pose, color: CAR_COLORS[color % CAR_COLORS.length] });
  }
  for (const [name, group] of groups) {
    group.fleet = new MovingFleet(
      models[name],
      group.spaces.map((s) => s.color)
    );
  }
  // Repack static LODs near the driver only on cell changes. The Babylon
  // upload combines parked and moving streams in the same draw per material.
  let lastX = Infinity,
    lastY = Infinity,
    visible = 0;
  function select(player) {
    const { x, y, z } = player;
    if ((x - lastX) ** 2 + (y - lastY) ** 2 < 9) return visible;
    lastX = x;
    lastY = y;
    visible = 0;
    const eye = { x, y: z, z: -y };
    for (const { fleet, spaces } of groups.values()) {
      for (let i = 0; i < spaces.length; i++) {
        const p = spaces[i];
        if ((x - p.x) ** 2 + (y - p.y) ** 2 > 128 ** 2) continue;
        fleet.setPose(i, p.x, p.y, p.z, p.heading, eye, p.pitch, p.roll);
        visible++;
      }
      fleet.commit();
    }
    return visible;
  }
  function reset() {
    lastX = Infinity;
    for (const { fleet } of groups.values()) fleet.distant.fill(0);
  }
  return { groups, bodies, select, reset };
}
