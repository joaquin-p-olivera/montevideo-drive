// Loads are fractions of vehicle weight. Contact order is FL, FR, RL, RR.
// A tyre loses lateral capacity as its share of the axle load increases.
const clamp = (v, limit) => Math.max(-limit, Math.min(limit, v));
export class AxleLoad {
  constructor([half, track], sport) {
    this.wheelbase = half * 2;
    this.track = track * 2;
    this.height = sport ? 0.49 : 0.57;
    this.staticFront = sport ? 0.52 : 0.61;
    this.response = sport ? 13 : 9;
    // Front share of elastic roll resistance. The softer saloon carries
    // proportionately more of the lateral transfer on its driven front axle.
    this.rollBias = sport ? 0.51 : 0.68;
    this.normal = [0, 0, 0, 0];
    this.patches = [0, 0, 0, 0];
    this.reset();
  }

  reset() {
    this.fore = this.side = this.bump = this.twist = 0;
    this.previous = null;
    this.capacity = 1;
    this.front = this.staticFront;
    this.distribute();
  }

  distribute() {
    // Actual transfer cannot exceed the entire weight on either axle.
    // Positive side means a left turn, loading the right contact patches.
    const f = this.front * 0.5,
      r = 0.5 - f;
    const df = clamp(this.side * this.rollBias, f);
    const dr = clamp(this.side * (1 - this.rollBias), r);
    this.normal[0] = f - df;
    this.normal[1] = f + df;
    this.normal[2] = r - dr;
    this.normal[3] = r + dr;
    this.frontLoss = (df / f) ** 2;
    this.rearLoss = (dr / r) ** 2;
  }

  // The springs resolve contact after the inertial transfer for this tick.
  // Keep the relative weights of the supporting tyres. Capacity already
  // accounts for imbalance and the controller scales grip by contact count.
  applyContacts(air, contacts) {
    if (contacts === 4) return;
    if (!contacts) {
      this.normal.fill(0);
      this.front = 0;
      return;
    }
    for (let i = 0; i < 4; i++) if (air[i] > 0) this.normal[i] = 0;
    const front = this.normal[0] + this.normal[1];
    const total = front + (this.normal[2] + this.normal[3]);
    // At full roll saturation the only remaining supports can start at zero.
    for (let i = 0; i < 4; i++) {
      if (!air[i]) this.normal[i] = total > 0 ? this.normal[i] / total : 1 / contacts;
    }
    this.front = total > 0 ? front / total : this.normal[0] + this.normal[1];
  }

  update(dt, v0, v, course, pitch) {
    const z = this.patches;
    // Three modes (heave, pitch, roll) already live in the road plane.
    // The fourth, diagonal articulation, lets one wheel ride a raised kerb.
    this.twist = clamp((z[0] - z[1] - z[2] + z[3]) / 4, 0.038);
    const travel = (v0 + v) * dt * 0.5;
    const slope = travel * Math.tan(pitch);
    this.bump *= Math.exp(-dt * 11);
    if (this.previous) {
      let rise = 0;
      for (let i = 0; i < 4; i++) {
        const step = z[i] - this.previous[i] - slope;
        rise += Math.max(0, Math.abs(step) - 0.018);
        this.previous[i] = z[i];
      }
      this.bump = Math.min(1, this.bump + rise / 0.24);
    } else this.previous = z.slice();
    const follow = 1 - Math.exp(-this.response * dt);
    const longitudinal = (v - v0) / dt + 9.81 * Math.sin(pitch);
    const lateral = (travel * course) / (dt * dt);
    const lever = this.height / 9.81;
    this.fore += (clamp((-longitudinal * lever) / this.wheelbase, 0.23) - this.fore) * follow;
    this.side += (clamp((lateral * lever) / this.track, 0.4) - this.side) * follow;
    this.front = this.staticFront + this.fore;
    this.distribute();
    // Calibrated on four loaded tyres. Cross-axle load imbalance and
    // sharp steps reduce the total available force until the springs settle.
    this.capacity =
      1 - 0.14 * (this.front * this.frontLoss + (1 - this.front) * this.rearLoss) - 0.16 * this.bump;
  }
}
