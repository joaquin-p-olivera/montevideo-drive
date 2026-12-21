// Report only what the current export can establish. A missing name is not
// a unique street, and a matched elevation does not certify an entire mesh.
export function coverageMetrics(buildings, roads) {
  const streets = new Map();
  let unnamed = 0,
    unknown = 0,
    defaults = 0;
  for (const road of roads) {
    const name = road.name?.trim().replace(/\s+/g, ' ').toUpperCase();
    const missingDirection = !road.direction || road.direction === 'unknown';
    const missingLimit = road.speedSource === 'default' || !road.speedSource;
    if (missingDirection) unknown++;
    if (missingLimit) defaults++;
    if (!name) {
      unnamed++;
      continue;
    }
    streets.set(name, streets.get(name) || missingDirection || missingLimit);
  }
  return [
    [
      'Mallas sin intervención registrada',
      buildings.filter((b) => !b.source && !b.panel).length,
      buildings.length,
    ],
    ['Tramos sin nombre', unnamed, roads.length],
    ['Tramos sin sentido confirmado', unknown, roads.length],
    ['Tramos con límite por defecto', defaults, roads.length],
    ['Calles identificadas con datos pendientes', [...streets.values()].filter(Boolean).length, streets.size],
  ];
}
