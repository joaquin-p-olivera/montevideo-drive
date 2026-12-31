import { canClear, exitZone, halfLength } from './queue-control.mjs';
import { playerAhead } from './vehicle-contact.mjs';

const stride = 21;
let compiled;
function validate(api) {
  if (
    api.stride?.() !== stride ||
    !api.advance ||
    !api.turn ||
    !api.exits ||
    !api.cruise ||
    !api.fits ||
    !api.find_leaders
  )
    throw Error('Incompatible traffic.wasm');
  return api;
}

// Await this before creating actors. Older trafficSim query parameters are inert.
export async function loadTraffic(page, load = globalThis.fetch) {
  const status = page.documentElement.dataset;
  status.trafficSim = 'loading';
  try {
    const url = new URL('./traffic.wasm', page.baseURI);
    url.searchParams.set('v', globalThis.BUILD_ID || 'fleet-2');
    const response = await load(url);
    if (!response.ok) throw Error('Traffic WASM HTTP ' + response.status);
    const module = await WebAssembly.compile(await response.arrayBuffer());
    validate(new WebAssembly.Instance(module).exports);
    status.trafficSim = 'wasm';
    return module;
  } catch (cause) {
    status.trafficSim = 'error';
    const error = new Error('No se pudo cargar el tráfico de Rust (WASM). Reintentá la carga.', { cause });
    error.name = 'TrafficLoadError';
    throw error;
  }
}

export async function prepareTraffic() {
  if (!compiled && globalThis.document?.baseURI) compiled = await loadTraffic(document);
}

function instance() {
  // Offline Node checks use the exact same binary without an HTTP server.
  if (!compiled && globalThis.process?.getBuiltinModule) {
    const fs = globalThis.process.getBuiltinModule('node:fs');
    compiled = new WebAssembly.Module(fs.readFileSync(new URL('../public/traffic.wasm', import.meta.url)));
  }
  if (!compiled) throw Error('Traffic WASM must be ready before spawning vehicles');
  return validate(new WebAssembly.Instance(compiled).exports);
}

function buffers(api) {
  const capacity = api.capacity();
  const memory = api.memory.buffer;
  const lanes = new Uint32Array(memory, api.lanes(), capacity);
  const distances = new Float64Array(memory, api.distances(), capacity);
  const leaders = new Int32Array(memory, api.leaders(), capacity);
  const ids = new WeakMap();
  let next = 0;
  function snapshot(cars) {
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
  }
  return { snapshot, leaders, capacity };
}

// Standalone parity and microbenchmark entry point. Play calls advance instead.
export async function wasmLeaders(bytes) {
  const {
    instance: { exports: api },
  } = await WebAssembly.instantiate(bytes);
  const { snapshot, leaders } = buffers(api);
  return (cars, out) => {
    snapshot(cars);
    if (!api.find_leaders(cars.length)) throw Error('Traffic kernel rejected snapshot');
    out.set(leaders.subarray(0, cars.length));
    return out;
  };
}

export function trafficKernel(graph) {
  const api = instance();
  const { snapshot, leaders, capacity } = buffers(api);
  const exits = new Uint8Array(api.memory.buffer, api.exits(), capacity);
  const rows = new Float64Array(api.memory.buffer, api.drivers(), capacity * stride);
  const ranks = new Map(
    [...graph.nodes].sort((a, b) => a.id.localeCompare(b.id)).map((node, i) => [node, i])
  );
  const nodes = new Map();
  function key(node) {
    if (!nodes.has(node)) nodes.set(node, nodes.size + 1);
    return nodes.get(node);
  }
  function constraint(car, body, dt, walker = false) {
    const hit = body && playerAhead(car.body, body);
    return hit ? api.cruise(hit.gap, walker ? 0 : hit.speed, car.v, dt, walker) : Infinity;
  }
  return {
    leaders,
    fits: (rear, half) => api.fits(rear, half, exitZone) !== 0,
    turn(car, routes, fits, random) {
      if (routes.length > capacity) throw new RangeError('Too many traffic exits');
      for (let i = 0; i < routes.length; i++) exits[i] = Number(fits(car, routes[i]));
      const index = api.turn(routes.length, random);
      if (index < 0) throw Error('Traffic WASM rejected route');
      return routes[index];
    },
    steps: 0,
    advance(cars, gates, lights, t, dt, fits, player, coaches, walker) {
      snapshot(cars);
      nodes.clear();
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i],
          gate = gates.get(car.edge)?.[+car.forward];
        const half = halfLength(car);
        let gap = gate
          ? car.edge.length - car.s - Math.min(gate.line + half, car.edge.length * 0.8)
          : Infinity;
        const yieldTo = gate?.yieldTo;
        const station = car.s - (car.bend?.offset ?? 0);
        const crossing = yieldTo && station < yieldTo.stop && yieldTo.occupied() ? yieldTo : gate?.crossing;
        const distance = crossing ? crossing.stop - station - half : Infinity;
        const interior = distance >= -1e-6 && distance <= 32;
        const approach = interior ? crossing : gate;
        if (interior) gap = distance;
        // The kernel treats gaps down to -1e-6 as on the line. A tiny
        // negative remainder must not beat zero stopping distance on amber.
        if (car.v === 0 && gap < 0 && gap >= -1e-6) gap = 0;
        const near = gate && gate.start !== approach.finish && gap >= -1e-6 && gap <= 32;
        const light =
          interior && approach === yieldTo
            ? 'red'
            : near && lights?.stateAt(approach.end.x, approach.end.y, [approach.dx, approach.dy], t);
        let limit = Math.min(constraint(car, player, dt), constraint(car, walker, dt, true));
        // Leave a braking step before the occupied crossing. The kernel
        // still enforces its hard bumper limit and owns the speed update.
        if (interior && approach === yieldTo)
          limit = Math.min(limit, distance <= 2 * dt * dt + 1e-6 ? 0 : Math.sqrt(8 * distance) - 4 * dt);
        const lead = !car.bus && car.edge.turnLead?.[+car.forward];
        if (car.bend?.speed) limit = Math.min(limit, car.bend.speed);
        if (lead && !car.bend) {
          // Use the same braking envelope for the tight join and wider turnaround.
          const speed = gate?.turnaround?.speed ?? gate?.join?.curve.speed ?? 5;
          const left = Math.max(0, car.edge.length - lead - car.s);
          limit = Math.min(limit, Math.sqrt(speed * speed + 7.2 * left));
        }
        for (const bus of coaches) limit = Math.min(limit, constraint(car, bus, dt));
        // Driver in simulation/traffic.rs. No object identity crosses the boundary.
        const j = i * stride;
        rows[j] = car.v;
        rows[j + 1] = car.edge.speed;
        rows[j + 2] = car.body?.half ?? (car.bus ? 6 : 2.4);
        rows[j + 3] = half;
        rows[j + 4] = gate ? key(gate.start) : 0;
        rows[j + 5] = gate ? key(approach.finish) : 0;
        rows[j + 6] = gap;
        rows[j + 7] = approach?.dx ?? 0;
        rows[j + 8] = approach?.dy ?? 0;
        rows[j + 9] = Number(!!car.edge.major);
        rows[j + 10] = ranks.get(gate?.from) ?? 0;
        rows[j + 11] = light === 'red' ? 2 : light === 'yellow' ? 1 : 0;
        rows[j + 12] = Number(!near || interior || canClear(car, gate.end, fits));
        rows[j + 13] = Number(!!car.yellowStop);
        rows[j + 14] = car.waitingAt ?? Infinity;
        rows[j + 15] = car.bus ? (car.boarding ?? Infinity) : Infinity;
        rows[j + 16] = car.wait ?? 0;
        rows[j + 17] = Number(!!car.served);
        rows[j + 18] = limit;
      }
      if (!api.advance(cars.length, dt, t, exitZone)) throw Error('Traffic WASM rejected frame');
      this.steps++;
    },
    apply(car, i) {
      const j = i * stride;
      car.yellowStop = !!rows[j + 13];
      car.waitingAt = Number.isFinite(rows[j + 14]) ? rows[j + 14] : null;
      if (car.bus) {
        car.wait = rows[j + 16];
        car.served = !!rows[j + 17];
      }
      car.v = rows[j + 19];
      car.s = rows[j + 20];
    },
  };
}
