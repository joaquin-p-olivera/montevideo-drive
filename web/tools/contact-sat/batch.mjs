import { vehicleContact } from '../../src/vehicle-contact.mjs';

// One explicit query shape and a stable, dense snapshot of finite vehicle bodies.
// Return every contact in input order, including repeated references.
export function jsContacts(x, y, heading, shape, bodies) {
  const hits = [];
  for (const other of bodies) {
    const hit = vehicleContact(x, y, heading, other, shape);
    if (hit) hits.push(hit);
  }
  return hits;
}

// Only used by this experiment. The caller must explicitly provide a compiled
// module. Missing support uses JS; reject incompatible binaries rather than
// accidentally benchmarking JS twice.
export function contactBatch(module) {
  if (!module || typeof WebAssembly === 'undefined') return jsContacts;
  const api = new WebAssembly.Instance(module).exports;
  if (api.stride?.() !== 6 || api.capacity?.() !== 4096 || !api.contacts) throw Error('Unexpected SAT ABI');
  const capacity = api.capacity();
  const data = new Float64Array(api.memory.buffer, api.rows(), capacity * 6);
  return (x, y, heading, shape, bodies) => {
    const hits = [];
    const c = Math.cos(heading),
      s = Math.sin(heading);
    for (let base = 0; base < bodies.length; base += capacity) {
      const count = Math.min(capacity, bodies.length - base);
      for (let i = 0; i < count; i++) {
        const other = bodies[base + i],
          j = 6 * i;
        data[j] = other.x;
        data[j + 1] = other.y;
        data[j + 2] = Math.cos(other.heading);
        data[j + 3] = Math.sin(other.heading);
        data[j + 4] = other.half;
        data[j + 5] = other.width;
      }
      const n = api.contacts(count, x, y, c, s, shape.half, shape.width);
      if (n < 0 || n > count) throw Error('SAT batch rejected');
      for (let i = 0; i < n; i++) {
        const j = 6 * i;
        hits.push({ other: bodies[base + data[j]], nx: data[j + 1], ny: data[j + 2], shape });
      }
    }
    return hits;
  };
}
