// Persistent damage within one drive. Coordinates follow the model (+X nose,
// +Z right). Six zones bound both memory use and the cost of a long pile-up.
const unit = (v) => Math.max(0, Math.min(1, v));
export function damageAt(previous, x, z, delta, scrape = 0) {
  // Normal impulse per unit mass in m/s. Resting contact and parking taps
  // must not eat through the panels, even if the driver holds the throttle.
  if (!(delta > 1.45)) return previous;
  const severity = unit((delta - 1.45) / 10);
  const zones = previous?.zones.slice() ?? [0, 0, 0, 0, 0, 0];
  const side = Math.abs(x) < 1.48;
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
  return { zones, lamps, wheels, engine, flats, drag, pull, x, z, sparks: unit(scrape / 7) };
}
