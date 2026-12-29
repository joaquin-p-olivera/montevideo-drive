// Replace each crossing triangle once. Physics keeps the original city arrays.
export function applyCorridor(city, pack) {
  if (pack.version !== 1 || pack.core !== city.core) throw Error('Incompatible corridor core');
  const a = city.arrays,
    { points, changes } = pack.road;
  if (points.length % 3 || !points.every(Number.isFinite)) throw Error('Invalid corridor positions');
  const road_pos = new Float32Array(a.road_pos.length + points.length);
  road_pos.set(a.road_pos);
  road_pos.set(points, a.road_pos.length);
  const roads = { road_pos };
  for (const name of ['road_idx', 'road_concrete_idx']) {
    const original = a[name],
      rows = changes[name];
    if (!rows.length) continue;
    const output = new Uint32Array(original.length + rows.reduce((n, row) => n + row.length - 4, 0));
    let cursor = 0,
      next = 0;
    for (const [offset, ...faces] of rows) {
      if (
        !Number.isInteger(offset) ||
        offset < cursor ||
        offset % 3 ||
        offset + 3 > original.length ||
        ![6, 9].includes(faces.length) ||
        faces.some((i) => !Number.isInteger(i) || i < 0 || i >= road_pos.length / 3)
      )
        throw Error('Invalid corridor face');
      output.set(original.subarray(cursor, offset), next);
      next += offset - cursor;
      output.set(faces, next);
      next += faces.length;
      cursor = offset + 3;
    }
    output.set(original.subarray(cursor), next);
    roads[name] = output;
  }
  const fronts = new Set();
  for (const [i, id] of pack.fronts) {
    if (a.wall_bld[i] !== id || !a.wall_front[i]) throw Error('Invalid corridor frontage');
    fronts.add(i);
  }
  return { roads, fronts, revision: pack.revision };
}

export async function loadCorridor(city, search, request = fetch) {
  const query = new URLSearchParams(search);
  if (
    !query.has('test') ||
    query.has('solano') ||
    query.has('pair') ||
    query.get('corridor') !== 'rivera' ||
    !city.riveraPatch
  )
    return;
  try {
    const hash = city.riveraPatch;
    if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('Invalid patch digest');
    const response = await request('./babylon/sectors/rivera-' + hash + '.json', {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw Error('Corridor HTTP ' + response.status);
    const bytes = await response.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== hash)
      throw Error('Corrupt corridor patch');
    return applyCorridor(city, JSON.parse(new TextDecoder().decode(bytes)));
  } catch (error) {
    console.warn('Using original Play geometry', error);
  }
}
