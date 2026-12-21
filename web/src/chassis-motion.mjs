// Cosmetic suspension in the car's local frame (+X forward, +Y up, +Z right).
// Both axes use the same critically damped response, independent of frame rate.
export class ChassisMotion {
  constructor([halfLength, halfTrack]) {
    this.halfLength = halfLength;
    this.halfTrack = halfTrack;
    this.reset();
  }

  reset() {
    this.roll = this.pitch = this.rollRate = this.pitchRate = 0;
  }

  update(dt, previousSpeed, speed, yawDelta) {
    if (dt <= 0) return;
    const longitudinal = (speed - previousSpeed) / dt;
    const lateral = ((speed + previousSpeed) * 0.5 * yawDelta) / dt;
    // Left turns compress the right side. Positive acceleration lifts the nose.
    const roll = Math.max(-0.046, Math.min(0.046, lateral * 0.004));
    const pitch = Math.max(-0.026, Math.min(0.026, longitudinal * 0.0025));
    // Reserve clearance inside the 49 mm arches even under combined loads.
    const travel = Math.abs(roll) * (this.halfTrack + 0.12) + Math.abs(pitch) * this.halfLength;
    const scale = travel > 0.04 ? 0.04 / travel : 1;

    // Exact solution for a constant target over this frame.
    const omega = 13,
      decay = Math.exp(-omega * dt);
    const dr = this.roll - roll * scale,
      dp = this.pitch - pitch * scale;
    const vr = this.rollRate + dr * omega,
      vp = this.pitchRate + dp * omega;
    this.roll = roll * scale + (dr + vr * dt) * decay;
    this.pitch = pitch * scale + (dp + vp * dt) * decay;
    this.rollRate = (this.rollRate - omega * vr * dt) * decay;
    this.pitchRate = (this.pitchRate - omega * vp * dt) * decay;
  }
}
