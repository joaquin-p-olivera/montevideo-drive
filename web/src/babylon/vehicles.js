// Public URL keys are intentionally independent of the GLB filenames.
// The GT body uses the sedan's footprint and steering geometry.
export const vehicles = Object.freeze({
  gt: 'Sedán GT',
  sedan: 'Sedán',
  suv: 'SUV',
  hatch: 'Hatchback',
  van: 'Furgón',
});

export function selectedVehicle(value) {
  return typeof value === 'string' && Object.hasOwn(vehicles, value) ? value : 'gt';
}

export function vehicleShape(value) {
  const key = selectedVehicle(value);
  return key === 'gt' ? 'sedan' : key;
}
