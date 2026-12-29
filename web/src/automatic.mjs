// Ratios include the final drive and rolling radius (rpm per m/s).
// Pull at peak torque in each gear, calibrated in m/s² at the wheels.
const sport = {
  ratios: [555, 364, 270, 212, 174, 143],
  pull: [5.56, 5.03, 4.31, 3.76, 3.1, 2.45],
  shift: 5630,
  peak: 3970,
  delay: 0.19,
  idle: 845,
};
const saloon = {
  ratios: [520, 322, 230, 178, 139],
  pull: [3.86, 3.62, 2.94, 2.46, 2.03],
  shift: 4870,
  peak: 3290,
  delay: 0.29,
  idle: 790,
};
const saturate = (x) => Math.max(0, Math.min(1, x));

export class Automatic {
  constructor(rearDrive) {
    this.rearDrive = rearDrive;
    this.spec = rearDrive ? sport : saloon;
    this.reset();
  }
  reset() {
    this.gear = 0;
    this.rpm = this.spec.idle;
    this.remaining = this.spin = this.torque = this.travel = 0;
    this.regulator = 0;
    this.fresh = true;
  }
  step(dt, speed, gas, brake, grip, load) {
    const { ratios, pull, shift, peak, delay, idle } = this.spec;
    const v = Math.max(0, speed);
    const powered = gas > 0 && !brake && speed >= 0;
    this.remaining = Math.max(0, this.remaining - dt);
    let g = this.gear;
    if (this.fresh || v < 0.2) {
      g = 0;
      while (g + 1 < ratios.length && v * ratios[g] > 3200) g++;
      this.remaining = 0;
    } else if (!this.remaining) {
      // Lift early into a cruising ratio. Reapplying W selects the lowest
      // safe gear, leaving headroom before the next upshift.
      if (powered) {
        while (g > 0 && ratios[g - 1] * v < shift * 0.84) g--;
      } else if (g > 0 && ratios[g] * v < 1260) g--;
      if (g + 1 < ratios.length && ratios[g] * v > (powered ? shift : 3200)) g++;
      if (g !== this.gear) this.remaining = delay;
    }
    this.gear = g;
    const coupling = 1 - 0.81 * Math.sin((Math.PI * this.remaining) / delay);
    // The converter locks as the governor trims power near the speed cap.
    const governor = powered ? saturate(1 - ((this.rearDrive ? 150 : 130) / 3.6 - v) / 1.4) : 0;
    this.regulator += (governor - this.regulator) * (1 - Math.exp(-dt * 2.4));
    const target =
      Math.max(idle, Math.abs(speed) * ratios[g] * (1 - 0.085 * this.regulator)) +
      (powered ? 850 * Math.exp(-v / 4) + this.spin * 1230 : 0);
    this.rpm += (Math.min(6500, target) - this.rpm) * (this.fresh && v > 0 ? 1 : 1 - Math.exp(-dt * 14));
    this.fresh = false;
    const curve = 1 - 0.18 * ((this.rpm - peak) / peak) ** 2;
    const launch = 1 - 0.38 * Math.exp(-v / 1.85);
    const demand = powered ? pull[g] * launch * curve * coupling : 0;
    const driven = this.rearDrive ? 1 - load.front : load.front;
    const limit = (this.rearDrive ? 10.6 : 8.1) * driven * grip;
    const slip = saturate((demand - limit) / 2.4);
    this.spin += (slip - this.spin) * (1 - Math.exp(-dt * (slip > this.spin ? 14 : 7)));
    this.travel += dt * 4.2 * this.spin;
    const thrust = Math.min(demand, limit);
    this.torque = powered
      ? coupling * (1 - 0.7 * this.regulator)
      : gas < 0 && speed <= 0 && !brake
        ? 0.42
        : 0;
    const coast = saturate(v / 4) * (0.13 + 0.78 * saturate((this.rpm - idle) / 4350)) * coupling;
    return { thrust, coast };
  }
}
