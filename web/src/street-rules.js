// Shared by routing and curbside placement. Direction is relative to the
// exported pts array, so two carriageways of one avenue may differ.
const limits = new Map([
  ['AV GRAL RIVERA',45],
  ['AV MCAL FRANCISCO SOLANO LOPEZ',45],
  ['RBLA REPUBLICA DE CHILE',60],
  ['BV JOSE BATLLE Y ORDOÑEZ',60],
]);

export function streetRules(segment) {
  const name = segment.name || null;
  const explicit = Number.isFinite(segment.speed_kmh) && segment.speed_kmh > 0;
  // Legacy two_way can be a geometry heuristic. In particular, false
  // does not establish which end is the legal entrance to the street.
  const direction = ['both','forward','reverse'].includes(segment.direction)
    ? segment.direction : 'unknown';
  return {
    name, direction,
    speedKmh: explicit ? segment.speed_kmh : limits.get(name) ?? 45,
    speedSource: explicit ? 'segment' : limits.has(name) ? 'street' : 'default',
  };
}

// Null means the survey does not establish a legal direction here.
export function allowsTravel(rules, forward) {
  if (rules.direction === 'unknown') return null;
  return rules.direction === 'both' || rules.direction === (forward ? 'forward' : 'reverse');
}
