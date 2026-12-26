// Ease off the clutch over the first metre per second. Keep the full
// emergency deceleration and leave final bumper limits to the controller.
export function approachSpeed(v, target, dt) {
  const acceleration = 1.7 + 0.8 * Math.min(1, v);
  return v + Math.max(-6 * dt, Math.min(acceleration * dt, target - v));
}

// Wheel angle in radians. Rate limiting removes the instant snap to full
// lock at a route boundary without changing the collision trajectory.
export function frontAngle(previous, delta, dt) {
  const goal = Math.max(-0.39, Math.min(0.39, delta));
  return previous + Math.max(-2.6 * dt, Math.min(2.6 * dt, goal - previous));
}

export function driverLights(car, oldSpeed, turnDelta, time, dt, spawn) {
  // The simulation only chooses a route at the node. Signal the accepted
  // turn, never a speculative exit that the queue controller might reject.
  if (spawn) {
    car.turn = 0;
    car.turnStart = 0;
  } else if (Math.abs(turnDelta) > 0.42) {
    car.turn = Math.sign(turnDelta);
    car.turnStart = time;
  }
  const elapsed = time - car.turnStart;
  if (elapsed >= 1.8) car.turn = 0;
  car.indicator = car.turn && elapsed % 0.72 < 0.36 ? car.turn : 0;
  car.braking = car.v < 0.1 || oldSpeed - car.v > 0.35 * dt;
}
