// The crossing lock covers the first six metres of each departure.
// An entering vehicle should be able to leave that zone with its rear
// bumper and still have two metres before the nearest downstream bumper.
export const exitZone = 6;
export const halfLength = (car) => car.body?.half ?? (car.bus ? 6 : 2.3);

export function queueSnapshot(cars, gates) {
  const room = new Map();
  for (const car of cars) {
    const lane = gates.get(car.edge)?.[+car.forward];
    if (!lane) continue;
    const rear = car.s - halfLength(car);
    if (rear < (room.get(lane) ?? Infinity)) room.set(lane, rear);
  }
  return (car, route) => {
    const lane = gates.get(route.edge)?.[+route.forward];
    return (room.get(lane) ?? Infinity) >= exitZone + 2 * halfLength(car) + 2;
  };
}

export function nextBusLeg(car) {
  const index = car.path.findIndex((leg) => leg.edge === car.edge);
  return car.path[(index + 1) % car.path.length];
}

export function canClear(car, end, fits) {
  // Service vehicles cannot divert. The last stop recycles a bus at the
  // opposite end, so the receiving lane there must be clear as well.
  if (car.bus) return fits(car, nextBusLeg(car));
  let through = false;
  for (const route of end.out) {
    if (route.edge === car.edge) continue;
    through = true;
    if (fits(car, route)) return true;
  }
  // Preserve the controller's turnaround at a two-way dead end.
  return !through && (!end.out.length || fits(car, end.out[0]));
}
