// The URL pins the exact serialized index. Content hashes bind all member files.
const hash = /^[a-f0-9]{64}$/;

export function nearIndex(index, catalog) {
  if (
    index.kind !== 'regional-stream-detail' ||
    index.schemaVersion !== 1 ||
    !index.inspectionOnly ||
    !hash.test(index.integration) ||
    index.worldRevision !== (catalog.sourceWorldRevision ?? catalog.revision) ||
    (catalog.integration && catalog.integration !== index.integration)
  )
    throw new Error('Different regional base');
  const tiles = new Map(catalog.tiles.map((t) => [t.id, t]));
  const near = new Map();
  for (const entry of index.tiles) {
    const tile = tiles.get(entry.id);
    if (
      !tile ||
      near.has(entry.id) ||
      !hash.test(entry.package) ||
      JSON.stringify(tile.origin) !== JSON.stringify(entry.origin) ||
      ['buildings', 'streets', 'terrain'].some((key) => entry.base[key] !== tile.assets[key].sha256)
    )
      throw new Error('Incompatible near sector');
    const names = new Set();
    let bytes = 0;
    const members = entry.members.map(({ name, sha256, bytes: size }) => {
      if (
        !/^(near|shell|[a-f0-9]{24})\.glb$/.test(name) ||
        names.has(name) ||
        !hash.test(sha256) ||
        !Number.isSafeInteger(size) ||
        size < 20
      )
        throw new Error('Invalid near model');
      names.add(name);
      bytes += size;
      return { name, sha256, bytes: size, path: 'near/' + tile.id + '/' + name };
    });
    if (!members.length || !Number.isSafeInteger(bytes) || names.has('shell.glb') !== names.has('near.glb'))
      throw new Error('Incomplete near package');
    near.set(tile.id, { bytes, members });
  }
  return near;
}

export async function loadNearIndex(url, catalog, expected) {
  if (!hash.test(expected)) throw new Error('Invalid near index pin');
  const response = await fetch(new URL('./near/stream.json', url), { cache: 'no-cache' });
  if (!response.ok) throw new Error('Near index HTTP ' + response.status);
  const bytes = await response.arrayBuffer();
  const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (x) =>
    x.toString(16).padStart(2, '0')
  ).join('');
  if (actual !== expected) throw new Error('Near index checksum mismatch');
  return nearIndex(JSON.parse(new TextDecoder().decode(bytes)), catalog);
}

export async function loadGroups(task, signal, load) {
  const groups = [];
  const grouped = task.layer === 'near' || task.layer === 'rivera40';
  try {
    for (const asset of grouped ? task.asset.members : [task.asset]) {
      signal.throwIfAborted();
      const name = grouped ? task.key + '/' + asset.name : task.key;
      groups.push(await load(asset, name));
      signal.throwIfAborted();
    }
    return { owner: task.tile.id, groups };
  } catch (error) {
    for (const group of groups) group.container.dispose();
    throw error;
  }
}
