// Keep the existing Rivera shortcuts, using only production vehicles and cast.
// Named reparto scenes have their own actors and must keep their own loader.
export function modelTrial(params) {
  const requested = params.get('models');
  if (!['people', 'civil', 'taxi', 'all'].includes(requested)) return null;
  const choice = params.get('reparto');
  if (choice !== null && !/^(?:[0-9]|1[0-5])$/.test(choice)) return null;
  const people = requested === 'people' || requested === 'all';
  if (!people && choice !== null) return null;
  const vehicle = requested === 'taxi' || requested === 'all' ? 'taxi' : 'sedan';
  return { requested, vehicle, pair: people ? Number(choice ?? 10) : null };
}

export function trialResult(trial, pilot) {
  const slots = [pilot.wardrobe?.commuter, pilot.wardrobe?.resident];
  const actors = slots.map((actor) => actor?.entry?.key ?? null);
  const people = actors.filter(Boolean).length;
  const ready =
    pilot.vehicle === trial.vehicle &&
    pilot.hero?.triangles > 0 &&
    slots.every(
      (actor, i) =>
        actor?.rig &&
        (trial.pair === null
          ? !actor.entry
          : actor.entry && actor.castIndex === trial.pair * 2 + i && actor.atlasReady?.())
    );
  return {
    requested: trial.requested,
    vehicle: pilot.vehicle,
    pair: trial.pair,
    people,
    actors,
    ready: !!ready,
  };
}
