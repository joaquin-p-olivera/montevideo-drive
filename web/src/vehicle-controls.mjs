// Heading increases to the left. Integrate signed travel across the ±π wrap.
export class VehicleLights {
  constructor() {
    this.reset();
  }

  reset() {
    this.mode = 'auto';
    this.select(0);
  }

  select(signal) {
    this.signal = signal;
    this.phase = 0;
    this.turn = 0;
    this.previous = undefined;
  }

  press(code) {
    if (code === 'KeyL') {
      this.mode = { auto: 'baja', baja: 'alta', alta: 'apagada', apagada: 'auto' }[this.mode];
    } else {
      const signal = { KeyQ: 1, KeyE: -1, KeyB: 2 }[code];
      if (!signal) return false;
      this.select(this.signal === signal ? 0 : signal);
    }
    return true;
  }

  advance(dt, car) {
    if (!this.signal) return;
    this.phase = (this.phase + dt) % 0.7;
    if (this.signal === 2) return;
    if (this.previous !== undefined && car.v > 0) {
      const delta = car.heading - this.previous;
      this.turn = Math.max(0, this.turn + this.signal * Math.atan2(Math.sin(delta), Math.cos(delta)));
      if (this.turn > 0.32 && Math.abs(car.steer) < 0.12) this.select(0);
    }
    this.previous = car.heading;
  }

  // Incandescent filament warms and cools inside the relay pulse.
  get filament() {
    if (!this.flashing) return 0;
    return Math.min(1, (this.phase + 0.01) / 0.07, (0.35 - this.phase) / 0.09);
  }

  get flashing() {
    return this.phase < 0.35 ? this.signal : 0;
  }
}

// Keep full lock for manoeuvres. At speed, soften initial keyboard taps
// and return faster when released or correcting in the opposite direction.
export function steering(steer, input, speed, dt, rate = 6) {
  const weight = Math.min(1, Math.max(0, (Math.abs(speed) - 12) / 10));
  const response = input === 0 || input * steer < 0 ? 1 + weight : 1 - 0.45 * weight;
  return steer + (input - steer) * Math.min(1, dt * rate * response);
}
