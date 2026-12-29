// East/north in metres, z at the soles. Camera yaw is independent of the
// body's heading, so strafing does not steer the next frame's input.
const STEP = 1 / 120;
const WALK = 1.65,
  RUN = 5.4;
const TURN = 1 - Math.exp(-13 * STEP);

export class Walker {
  constructor(physics) {
    this.physics = physics;
    this.pos = { x: 0, y: 0, z: 0 };
    this.heading = this.speed = this.verticalSpeed = 0;
    this.blockedSpeed = this.vx = this.vy = this.remainder = 0;
    this.grounded = true;
    this.jumpHeld = this.jumpPending = false;
  }

  place(x, y, z, heading = 0) {
    this.contacts = null;
    this.physics.reset();
    const floor = this.physics.floorAt?.(x, y) ?? z ?? 0;
    Object.assign(this.pos, { x, y, z: z ?? floor });
    this.heading = heading;
    this.grounded = this.pos.z <= floor + 0.01;
    this.blockedSpeed = this.vx = this.vy = this.speed = this.verticalSpeed = this.remainder = 0;
    this.jumpHeld = this.jumpPending = false;
  }

  update(dt, input, yaw) {
    // Preserve a short tap between simulation ticks on high-refresh displays.
    const jump = input.down('Space');
    if (jump && !this.jumpHeld && this.grounded) this.jumpPending = true;
    this.jumpHeld = jump;

    const forward = input.axis(['KeyS'], ['KeyW']);
    const right = input.axis(['KeyA'], ['KeyD']);
    const magnitude = Math.hypot(forward, right);
    const pace = input.down('ShiftLeft', 'ShiftRight') ? RUN : WALK;
    const scale = pace / Math.max(1, magnitude);
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const tx = (c * forward + s * right) * scale;
    const ty = (s * forward - c * right) * scale;
    const facing = Math.atan2(ty, tx);

    // Bound catch-up after tab suspension and keep fractional frames.
    this.blockedSpeed = 0;
    this.remainder += Math.min(0.1, Math.max(0, dt));
    while (this.remainder + 1e-12 >= STEP) {
      this.remainder -= STEP;
      if (magnitude) {
        const delta = facing - this.heading;
        this.heading += Math.atan2(Math.sin(delta), Math.cos(delta)) * TURN;
      }
      // Limit the velocity change as a vector, including on diagonals.
      // Take-off preserves momentum, with less steering authority in air.
      const acceleration = this.grounded ? (magnitude ? 13 : 19) : 3;
      const dx = tx - this.vx,
        dy = ty - this.vy;
      const blend = Math.min(1, (acceleration * STEP) / (Math.hypot(dx, dy) || 1));
      this.vx += dx * blend;
      this.vy += dy * blend;
      const { x, y } = this.pos;
      const slide = this.contacts?.slide(this.pos, this.vx, this.vy, STEP);
      const state = this.physics.step(
        this.pos,
        slide?.x ?? this.vx,
        slide?.y ?? this.vy,
        this.jumpPending,
        STEP
      );
      this.jumpPending = false;
      this.grounded = state.grounded;
      this.verticalSpeed = state.verticalSpeed;
      // Feed back the actual slide so a wall cannot store hidden momentum.
      const vx = (this.pos.x - x) / STEP;
      const vy = (this.pos.y - y) / STEP;
      // Animation reads only the velocity removed by contact, not the
      // preceding braking input. Keep the largest impulse across substeps.
      this.blockedSpeed = Math.max(this.blockedSpeed, Math.hypot(this.vx - vx, this.vy - vy));
      this.vx = vx;
      this.vy = vy;
      this.speed = Math.hypot(this.vx, this.vy);
    }
  }
}
