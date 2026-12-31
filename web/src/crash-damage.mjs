// Persistent damage within one drive. Coordinates follow the model (+X nose,
// +Z right). Mechanical zones are independent of the local dents in the sheet metal.
const unit = (v) => Math.max(0, Math.min(1, v));

// Keep contact patches in body space. Nearby hits strengthen one crease.
// If the budget is full keep the strongest patches, including earlier ones.
function record(previous, hit) {
  const contacts = previous?.contacts.slice() ?? [];
  const index = contacts.findIndex((c) => c.face === hit.face && Math.hypot(c.x - hit.x, c.z - hit.z) < 0.18);
  if (index >= 0) {
    const old = contacts[index];
    const dominant = old.depth >= hit.depth ? old : hit;
    contacts[index] = {
      ...dominant,
      depth: unit(old.depth + hit.depth),
      radius: Math.max(old.radius, hit.radius),
    };
  } else {
    contacts.push(hit);
    if (contacts.length > 12) contacts.sort((a, b) => b.depth - a.depth).pop();
  }
  return contacts;
}

export function damageAt(previous, x, z, delta, scrape = 0, normal) {
  // Normal impulse per unit mass in m/s. Resting contact and parking taps
  // must not eat through the panels, even if the driver holds the throttle.
  if (!(delta > 1.45)) return previous;
  const severity = unit((delta - 1.45) / 10);
  const zones = previous?.zones.slice() ?? [0, 0, 0, 0, 0, 0];
  const side = Math.abs(x) < 1.48;
  const face = side ? (z > 0 ? 'right' : 'left') : x > 0 ? 'nose' : 'tail';
  const length = normal && Math.hypot(normal.x, normal.z);
  const nx = length ? normal.x / length : side ? 0 : Math.sign(x);
  const nz = length ? normal.z / length : side ? Math.sign(z) || -1 : 0;
  const radius = (side ? 0.38 : 0.49) + 0.38 * severity + Math.min(0.15, scrape * 0.009);
  const contacts = record(previous, { x, z, nx, nz, face, radius, depth: severity });
  // Bounded shader inputs for the deepest scrape on each door.
  const marks = [0, 0, 0, 0],
    strength = [0, 0, 0, 0];
  for (const contact of contacts) {
    if (contact.face !== 'left' && contact.face !== 'right') continue;
    const slot = (contact.face === 'right' ? 2 : 0) + Number(contact.x > 0);
    if (contact.depth > strength[slot]) {
      marks[slot] = contact.x;
      strength[slot] = contact.depth;
    }
  }
  const base = side ? 4 : x > 0 ? 0 : 2;
  const offset = Math.min(1, Math.abs(z) / 0.67);
  const wheels = previous?.wheels.slice() ?? [0, 0, 0, 0];
  for (let i = 0; i < 2; i++) {
    const near = i === Number(z > 0);
    const factor = near ? 1 : 1 - offset;
    if (side && !near) continue;
    zones[base + i] = unit(zones[base + i] + severity * factor);
    const axle = (x > 0 ? 0 : 2) + i;
    const direct = side ? unit((Math.abs(x) - 0.52) / 0.67) : offset * 0.84;
    if (near) wheels[axle] = unit(wheels[axle] + direct * unit((delta - 3) / 8));
  }
  const engine = unit((zones[0] + zones[1]) * 0.42 + 0.32 * Math.min(zones[0], zones[1]));
  const lamps = zones.slice(0, 4).map((d) => Number(d < 0.58));
  const flats = wheels.map((w) => unit((w - 0.58) / 0.22));
  const drag = Math.max(...flats);
  const pull = (wheels[0] - wheels[1]) * 0.023 + (wheels[2] - wheels[3]) * 0.007;
  return {
    contacts,
    marks,
    strength,
    zones,
    lamps,
    wheels,
    engine,
    flats,
    drag,
    pull,
    x,
    z,
    sparks: unit(scrape / 7),
  };
}
