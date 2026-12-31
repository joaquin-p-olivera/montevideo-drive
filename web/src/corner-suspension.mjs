// Four contact patches in FL, FR, RL, RR order. Heights are metres above
// the road mesh. Keep the wheel in free flight until it reaches the surface.
const limit = (x, bound) => Math.max(-bound, Math.min(x, bound));
export class CornerSuspension {
  constructor([half, track], sport) {
    this.half = half;
    this.track = track;
    this.rate = sport ? 16 : 12.6;
    this.damping = sport ? 0.62 : 0.48;
    this.reset();
  }
  reset() {
    this.hubs = Array.from({ length: 4 }, () => ({ speed: 0, air: 0, stroke: 0, rate: 0 }));
    this.offsets = [0, 0, 0, 0];
    this.contacts = 4;
    this.kick = this.roll = this.pitch = this.lift = this.shock = 0;
  }
  step(dt, car) {
    if (!dt) return;
    let shock = 0,
      resistance = 0,
      count = 0;
    const damage = car.impact?.damage;
    const { rate, damping, hubs } = this;
    const travel = car.v * dt;
    for (let i = 0; i < 4; i++) {
      const wheel = hubs[i],
        road = car.load.patches[i];
      const rise = road - (wheel.last ?? road);
      wheel.last = road;
      const step = rise - travel * Math.tan(car.pitch);
      const gap = wheel.air + wheel.speed * dt - 4.905 * dt * dt - rise;
      const wasUp = wheel.air > 0;
      // Small survey seams should not launch a car. A crest or kerb can.
      if (gap > (wasUp ? 0 : 0.083) && (wasUp || Math.abs(car.v) > 2.2)) {
        wheel.air = gap;
        wheel.speed -= 9.81 * dt;
      } else {
        count++;
        const landing = wasUp ? Math.max(0, -wheel.speed + rise / dt) : 0;
        wheel.air = 0;
        const bump = Math.abs(step) > 0.022 && !wasUp && Math.abs(car.v) > 0.6;
        wheel.speed = bump ? Math.min(1.7, Math.max(0, step / dt) * 0.18) : limit(rise / dt, 1.8);
        if (bump || landing > 0.45) {
          const hit = Math.min(
            1,
            Math.max(landing * 0.4, Math.abs(step) * Math.min(10, 1.45 * Math.abs(car.v)))
          );
          shock = Math.max(shock, hit);
          if (step > 0.083 && !wasUp) resistance += Math.min(0.2, 2.1 * step);
          wheel.rate -= Math.min(1.8, landing) * 0.55;
          wheel.stroke = limit(wheel.stroke - step, 0.064);
        }
      }
      // Damped sprung mass per corner. A positive stroke extends the leg.
      const wear = damage?.wheels[i] ?? 0;
      const w = rate * (1 - 0.22 * wear);
      wheel.rate -= dt * (w * w * wheel.stroke + 2 * damping * (1 - 0.5 * wear) * w * wheel.rate);
      wheel.stroke = limit(wheel.stroke + dt * wheel.rate, 0.064);
      this.offsets[i] = wheel.air;
    }
    this.contacts = count;
    this.shock = Math.max(shock, this.shock * Math.exp(-dt * 16));
    this.kick += dt * (shock * 3 - this.kick * 13);
    car.v = Math.sign(car.v) * Math.max(0, Math.abs(car.v) - resistance);
    const height = (i) =>
      hubs[i].air + hubs[i].stroke - 0.021 * (damage?.wheels[i] ?? 0) - 0.043 * (damage?.flats[i] ?? 0);
    const a = height(0),
      b = height(1),
      c = height(2),
      d = height(3);
    this.lift = (a + b + c + d) / 4;
    this.pitch = (a + b - c - d) / (4 * this.half);
    this.roll = (a - b + c - d) / (4 * this.track);
  }
}
