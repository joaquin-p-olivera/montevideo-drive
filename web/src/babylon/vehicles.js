// Public URL keys are intentionally independent of the GLB filenames.
// The GT and C-Elysée bodies use the sedan's footprint and steering geometry.
export const vehicles = Object.freeze({
  gt: 'Sedán GT',
  taxi: 'Taxi · Citroën C-Elysée',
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
  return key === 'gt' || key === 'taxi' ? 'sedan' : key;
}
