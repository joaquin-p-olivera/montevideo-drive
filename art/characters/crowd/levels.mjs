// Distance is measured from the camera to each route origin in metres.
export function level(distance, current) {
  if (current === undefined) return distance >= 24 ? 2 : distance >= 9 ? 1 : 0;
  if (distance >= 25 || (current === 2 && distance >= 23)) return 2;
  if (distance >= 10 || (current > 0 && distance >= 8)) return 1;
  return 0;
}
