// Read the live simulation buffers in survey coordinates. Only the playable
// walker uses this query. Nothing here changes routes or resolves collisions.
export function playerAwareness(people, traffic, lamps) {
  let scan = 0,
    hold = 0,
    cooldown = 0;
  const cue = { look: 0, brush: 0, contact: 0 };
  return (walker, dt) => {
    if (!dt) {
      scan = hold = cooldown = cue.look = cue.brush = cue.contact = 0;
      return cue;
    }
    scan -= dt;
    cooldown -= dt;
    hold -= dt;
    if (hold <= 0) cue.look = 0;
    if (scan > 0) return cue;
    scan = 0.075;
    const { pos, heading, speed } = walker;
    const c = Math.cos(heading),
      s = Math.sin(heading);
    let score = 0,
      glance = 0;
    cue.brush = cue.contact = 0;
    function visit(x, y, z, kind) {
      const dx = x - pos.x,
        dy = y - pos.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > 64) return;
      if (Math.abs((z ?? traffic.ground.heightAt(x, y)) - pos.z) > 1.65) return;
      const ahead = dx * c + dy * s,
        left = dy * c - dx * s;
      if (ahead < -0.12) return;
      if (kind !== 'car' && speed > 0.25 && ahead < 1.3) {
        // Narrow the shoulders going past a person or a lamp post.
        const radius = kind === 'pole' ? 0.45 : 0.67;
        const edge = Math.max(0, 1 - Math.abs(left) / (radius + 0.22));
        const brush = (left < 0 ? -1 : 1) * edge * Math.min(1, (1.3 - ahead) * 2);
        if (Math.abs(brush) > Math.abs(cue.brush)) cue.brush = brush;
        if (d2 < radius * radius) cue.contact = Math.max(cue.contact, 0.38 + 0.38 * edge);
      }
      if (kind === 'pole' || cooldown > 0 || speed > 3 || d2 < 0.65 || ahead < 0.15) return;
      const priority = (kind === 'car' ? 64 : 25) / d2;
      if (priority > 1 && priority > score) {
        const bearing = Math.atan2(left, ahead);
        if (Math.abs(bearing) < 0.2) return;
        glance = Math.max(-0.85, Math.min(0.85, bearing));
        score = priority;
      }
    }
    const { count, instanceMatrix } = people.torso;
    const m = instanceMatrix.array;
    for (let i = 0; i < count * 16; i += 16) visit(m[i + 12], -m[i + 14], m[i + 13], 'person');
    for (const [x, y, z] of lamps) visit(x, y, z, 'pole');
    if (cooldown <= 0)
      for (const car of traffic.cars)
        if (car.body && Math.abs(car.v) > 0.45)
          visit(car.body.x, car.body.y, car.mesh?.position.y ?? car.body.z, 'car');
    if (score) {
      cue.look = glance;
      hold = 0.46;
      cooldown = 2.8;
    }
    return cue;
  };
}
