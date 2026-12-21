// Each graph edge gets a stable integer. Its low bit encodes travel direction.
// No object identity crosses the WASM boundary.
export async function wasmLeaders(bytes) {
  const {
    instance: { exports: api },
  } = await WebAssembly.instantiate(bytes);
  const capacity = api.capacity();
  const memory = api.memory.buffer;
  const lanes = new Uint32Array(memory, api.lanes(), capacity);
  const distances = new Float64Array(memory, api.distances(), capacity);
  const leaders = new Int32Array(memory, api.leaders(), capacity);
  const ids = new WeakMap();
  let next = 0;
  return (cars, out) => {
    if (cars.length > capacity) throw new RangeError('Traffic kernel capacity exceeded');
    for (let i = 0; i < cars.length; i++) {
      const { edge, forward, s } = cars[i];
      let id = ids.get(edge);
      if (id === undefined) {
        id = next++;
        ids.set(edge, id);
      }
      lanes[i] = id * 2 + Number(forward);
      distances[i] = s;
    }
    if (!api.find_leaders(cars.length)) throw new Error('Traffic kernel rejected snapshot');
    out.set(leaders.subarray(0, cars.length));
    return out;
  };
}

// Keep JS active during download. Switching between frames requires no
// migration: only the current immutable snapshot enters the kernel.
export function createLeaderFinder(fallback, page = globalThis.document, load = globalThis.fetch) {
  if (!page?.URL || new URL(page.URL).searchParams.get('trafficSim') !== 'wasm') return fallback;
  const status = page.documentElement.dataset;
  const url = new URL('./traffic.wasm', page.baseURI);
  url.searchParams.set('v', globalThis.BUILD_ID || 'dev');
  let resolve = fallback;
  function disable(error) {
    resolve = fallback;
    status.trafficSim = 'fallback';
    console.warn('Traffic WASM unavailable, using JS', error);
  }
  status.trafficSim = 'loading';
  (async () => {
    const response = await load(url);
    if (!response.ok) throw new Error('Traffic WASM HTTP ' + response.status);
    resolve = await wasmLeaders(await response.arrayBuffer());
    status.trafficSim = 'wasm';
  })().catch(disable);
  return (cars, out) => {
    if (resolve === fallback) return fallback(cars, out);
    try {
      return resolve(cars, out);
    } catch (error) {
      disable(error);
      return fallback(cars, out);
    }
  };
}
