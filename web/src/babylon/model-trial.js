// Only the optional civilian entry can supply these loaders. Never request
// a trial asset from the default game or infer success from the query.
export function modelTrial(requested) {
  if (!['people', 'civil', 'taxi', 'all'].includes(requested)) return null;
  return {
    requested,
    people: requested === 'all' || requested === 'people',
    vehicle: requested === 'all' ? 'taxi' : requested === 'people' ? null : requested,
  };
}

export function trialResult(trial, pilot) {
  const people =
    Number(pilot.wardrobe?.commuter?.p3d === 'jacket') + Number(pilot.wardrobe?.resident?.p3d === 'scarf');
  const vehicle = pilot.hero?.variant ?? pilot.vehicle;
  return {
    requested: trial.requested,
    vehicle,
    people,
    ready: (!trial.vehicle || trial.vehicle === vehicle) && (!trial.people || people === 2),
  };
}
