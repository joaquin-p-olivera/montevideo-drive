// Optional ?solano=1 reads solano.json alongside world.json. Wrap the unmodified
// export_beach_access array as {revision: world.revision, references: rows}
// when staging that world. This checks consistency, not catalog authenticity.
import reference from '../../../pipeline/reference/places/buceo-solano-beach-access.json' with { type: 'json' };
import { tileAt, tileBounds, tileId, worldGrid } from './grid.mjs';

function matches(value, expected) {
  if (expected === null || typeof expected !== 'object') return value === expected;
  return (
    value !== null &&
    typeof value === 'object' &&
    Array.isArray(value) === Array.isArray(expected) &&
    Object.keys(value).length === Object.keys(expected).length &&
    Object.keys(expected).every((key) => Object.hasOwn(value, key) && matches(value[key], expected[key]))
  );
}

export function solanoLookup(catalog, packet) {
  const { id, owner, worldXY, crs } = reference;
  const index = tileAt(...worldXY);
  const bounds = tileBounds(...index);
  const tileXY = worldXY.map((n, i) => Number((n - bounds[i]).toFixed(6)));
  const { revision } = catalog;
  if (
    typeof revision !== 'string' ||
    !/^[a-f0-9]{64}$/.test(revision) ||
    catalog.grid?.crs !== crs ||
    crs !== worldGrid.crs ||
    tileId(...index) !== owner ||
    !catalog.tiles.some((t) => t.id === owner && matches(t.bounds, bounds)) ||
    !matches(packet, { revision, references: [{ ...reference, tileXY }] })
  )
    throw new Error('Referencia de Solano incompatible con el catálogo');

  // StreamManager validates the entire grid and rejects duplicate tiles.
  // No retained registration across evictions, retries or delayed loads.
  const site = Object.freeze({
    id,
    revision,
    owner,
    crs,
    worldXY: Object.freeze([...worldXY]),
    tileXY: Object.freeze(tileXY),
    verticalSupport: null,
  });
  return (s) =>
    s.active.includes(owner) && !s.predicted.includes(owner) && s.loaded.includes(owner + '/props')
      ? site
      : null;
}
