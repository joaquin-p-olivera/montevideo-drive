// Signed speed in m/s. Releasing boost lowers the cap at the coasting rate,
// so existing momentum survives while braking can still slow the car faster.
export function nextCarSpeed(speed, dt, throttle, brake, boost) {
  const drag = 2.5 * dt;
  const maxSpeed = boost ? 33 : Math.min(33, Math.max(19, speed - drag));
  if (throttle > 0) speed += (speed < 0 ? 14 : 6.5) * dt;
  else if (throttle < 0) speed -= (speed > 0 ? 14 : 4) * dt;
  else speed -= Math.sign(speed) * Math.min(Math.abs(speed), drag);
  if (brake) speed -= Math.sign(speed) * Math.min(Math.abs(speed), 20 * dt);
  return Math.max(-7, Math.min(speed, maxSpeed));
}
