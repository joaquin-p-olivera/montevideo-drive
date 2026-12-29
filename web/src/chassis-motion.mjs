// Sprung body relative to the road plane through the four wheel contacts.
// Natural frequency (rad/s), damping ratio and radians per m/s² of load.
const standard = { frequency: 16, damping: 0.85, roll: 0.004, pitch: 0.0025 };
const sport = { frequency: 12, damping: 0.61, roll: 0.0052, pitch: 0.00345 };
const comfort = { frequency: 9.3, damping: 0.535, roll: 0.0075, pitch: 0.0046 };

export class ChassisMotion {
  constructor([halfLength, halfTrack], model) {
    this.halfLength = halfLength;
    this.halfTrack = halfTrack;
    this.tune = model === 'gt' ? sport : model === 'taxi' ? comfort : standard;
    this.reset();
  }

  reset() {
    this.roll = this.pitch = this.lift = 0;
    this.rollRate = this.pitchRate = this.liftRate = 0;
    this.roadZ = undefined;
  }

  update(dt, previousSpeed, speed, yawDelta, road) {
    if (dt <= 0) return;
    const longitudinal = (speed - previousSpeed) / dt;
    const travel = (speed + previousSpeed) * 0.5 * dt;
    const lateral = (travel * yawDelta) / (dt * dt);
    const { frequency, damping, roll, pitch } = this.tune;
    // Only a change of plane or an unexpected step excites the springs.
    // Constant grades don't keep compressing the suspension.
    if (road && !road.corners) {
      if (this.roadZ !== undefined) {
        const bump = road.z - this.roadZ - travel * Math.tan(this.roadPitch);
        this.lift -= Math.max(-0.04, Math.min(0.04, bump));
        this.pitch -= Math.max(-0.03, Math.min(0.03, road.pitch - this.roadPitch));
        this.roll -= Math.max(-0.04, Math.min(0.04, road.roll - this.roadRoll));
      }
      this.roadZ = road.z;
      this.roadPitch = road.pitch;
      this.roadRoll = road.roll;
    }
    // Exact damped spring response to a constant load over this tick.
    const decay = frequency * damping;
    const w = Math.sqrt(frequency ** 2 - decay ** 2);
    const e = Math.exp(-decay * dt);
    const c = e * Math.cos(w * dt);
    const s = (e * Math.sin(w * dt)) / w;
    const spring = (axis, rate, target) => {
      const delta = this[axis] - target;
      const velocity = this[rate];
      this[axis] = target + delta * (c + decay * s) + velocity * s;
      this[rate] = velocity * (c - decay * s) - frequency ** 2 * delta * s;
    };
    spring('roll', 'rollRate', Math.max(-0.055, Math.min(0.055, lateral * roll)));
    spring('pitch', 'pitchRate', Math.max(-0.033, Math.min(0.033, longitudinal * pitch)));
    spring('lift', 'liftRate', 0);
    // Leave clearance inside the 49 mm arches even at combined peak travel.
    const excursion =
      Math.abs(this.roll) * (this.halfTrack + 0.12) +
      Math.abs(this.pitch) * this.halfLength +
      Math.abs(this.lift);
    const remaining = (road?.corners ? 0.052 : 0.04) - Math.abs(road?.load?.twist ?? 0);
    if (excursion > remaining) {
      const scale = remaining / excursion;
      this.roll *= scale;
      this.pitch *= scale;
      this.lift *= scale;
    }
  }
}
