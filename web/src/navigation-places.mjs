// Buceo export, east/north metres. Each pin is a public sidewalk approach,
// not a roof centre, shop interior or street-centre waypoint. Keep the IDs
// stable across changes to the map labels and municipal feature ordering.
const places = [
  // beach.js START, rambla.js PARADOR (porch), IM promenade in props.rambla.
  ['playa', 'Playa del Buceo', 'Costa', 93.4, -51.4],
  ['parador', 'Parador de la rambla', 'Costa', 242.9, 37.5],
  ['paseo', 'Paseo de la rambla oeste', 'Costa', -251.2, -326.8],
  // Entrance from Solano. Descriptive label for the paths shown in
  // tools/coast.py ("plaza") and docs/buceo/terreno-y-luz.
  ['plaza', 'Plaza junto a Solano López', 'Referencias', 18.43, 35.82],
  ['diamantis', 'Galería de Diamantis', 'Referencias', -25.4, 253.7],
  // Surveyed façades in solano.js (iceCream, bakery, express, devoto,
  // carlotta). See docs/solano and docs/buceo/{escala-calle,norte}.
  ['bocatti', 'Heladería Bocatti', 'Comercios', -31.7, 99],
  ['brisas', 'Panadería Las Brisas', 'Comercios', -73.9, 157.4],
  ['tata', 'TaTa Express', 'Comercios', -93.1, 182.9],
  ['devoto', 'Devoto Express', 'Comercios', -133.8, 237.4],
  ['carlotta', 'Panadería Carlotta', 'Comercios', -168.5, 308.7],
  // IM street-name signs (props.furniture.names), with the approach on
  // the corner sidewalk. Use the opposite corner from TaTa for Solano.
  ['rivera-solano', 'Rivera y Solano López', 'Cruces', -85.5, 200.3],
  ['rivera-arrascaeta', 'Rivera y Arrascaeta', 'Cruces', 19.6, 280.4],
  ['rivera-velazco', 'Rivera y Ambrosio Velazco', 'Cruces', 213.7, 371.6],
  ['asamblea-espinosa', 'Asamblea y Juan M. Espinosa', 'Cruces', -263.4, 232],
  // IM stops in props.stops. Approach beside the shelter or sign pole.
  ['parada-asturias', 'Parada Rivera y Asturias', 'Paradas', 146, 352.2],
  ['parada-arrascaeta', 'Parada Arrascaeta y Verdi', 'Paradas', 89.1, 232.5],
  ['parada-verdi', 'Parada Verdi hacia 9 de Junio', 'Paradas', 411.2, 362],
];

export function buildPlaces(props, city, ground) {
  // Other districts also use local coordinates. Require the surveyed
  // Solano / Verdi junction before applying Buceo's local anchors.
  const buceo = props.furniture?.names?.some(
    ({ a, b, x, y }) =>
      [a, b].includes('AV MCAL FRANCISCO SOLANO LOPEZ') &&
      [a, b].includes('VERDI') &&
      Math.hypot(x + 35.8, y - 108.1) < 5
  );
  if (!buceo) return [];
  const [width, height] = city.size;
  return places.flatMap(([id, name, category, x, y]) => {
    if (
      Math.abs(x) >= width / 2 ||
      Math.abs(y) >= height / 2 ||
      ground.roofAt(x, y) ||
      !(ground.heightAt(x, y) >= 0)
    )
      return [];
    if (category === 'Paradas' && !props.stops?.some(([u, v]) => Math.hypot(x - u, y - v) < 3)) return [];
    return [{ id, name, category, x, y }];
  });
}
