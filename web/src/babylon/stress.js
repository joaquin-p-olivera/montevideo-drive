import { cadence } from './cadence.js';
import { profiles, checkProfile, diagnostics } from './profiles.js';
import { summarize } from './measurement.js';

// Same input at the same simulation tick, independent of monitor frequency.
const forward = new Set(['KeyW']),
  right = new Set(['KeyD']),
  exit = new Set(['KeyD', 'KeyW']);

// Recorded 60 Hz inputs for the Rivera turn. Pick a line for each surface
// so the benchmark follows Solano López with the normal tyre physics.
const gtTurn = [
  { turn: 118, accelerate: 210, straighten: 230 },
  { turn: 116, accelerate: 184, straighten: 239 },
  { turn: 108, accelerate: 125, straighten: 235 },
];
const taxiTurn = [
  { turn: 146, accelerate: 258, straighten: 258 },
  { turn: 114, accelerate: 114, straighten: 264 },
  { turn: 126, accelerate: 126, straighten: 278 },
];
const standardTurn = { turn: 136, accelerate: 248, straighten: 248 };

export function routeKeys(tick, model = 'gt', wet = 0) {
  const surface = wet >= 1 ? 2 : wet > 0 ? 1 : 0;
  const { turn, accelerate, straighten } =
    model === 'gt' ? gtTurn[surface] : model === 'taxi' ? taxiTurn[surface] : standardTurn;
  if (tick < turn || tick >= straighten) return forward;
  return tick < accelerate ? right : exit;
}

export function route(sim) {
  let tick = 0;
  return (seconds) => {
    const end = Math.min(520, Math.round(seconds * 60));
    if (end < tick) throw Error('Route must advance monotonically');
    while (tick < end) {
      sim.step(1 / 60, routeKeys(tick, sim.drive.model, sim.drive.car?.wet));
      tick++;
    }
    sim.engine.setPose(sim.drive.pose());
  };
}

export function timing(samples) {
  if (!samples.length) return null;
  const sorted = samples.slice().sort((a, b) => a - b);
  const q = (p) => +sorted[Math.ceil(p * sorted.length) - 1].toFixed(3);
  return { samples: sorted.length, p50Ms: q(0.5), p95Ms: q(0.95) };
}

export const levels = ['Ligera', 'Normal', 'Intensa'];
export async function benchmark(sim, level, settings, progress, signal) {
  const engine = sim.engine,
    frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const check = () => {
    if (signal.aborted || document.hidden)
      throw Error('Medición cancelada. Mantené la ventana visible y sin cambiar el tamaño.');
  };
  check();
  const { integral, fixed, targetFps = 0 } = settings;
  const limiter = cadence();
  async function nextPresentation() {
    let stamp;
    do {
      stamp = await frame();
      check();
    } while (!limiter.ready(stamp, targetFps));
    return stamp;
  }
  const verify = (state) =>
    checkProfile(
      level,
      state,
      targetFps
        ? {
            width: 1920,
            height: 1080,
            cars: settings.population?.cars ?? profiles[level].cars,
            people: settings.population?.people ?? profiles[level].people,
          }
        : {}
    );
  const duration = integral && fixed ? 24000 : 8000;
  const memory = () => performance.memory?.usedJSHeapSize ?? null;
  const heapStart = memory(),
    prepare = performance.now();
  sim.reset(level, settings.population);
  engine.setPose(sim.drive.pose());
  await engine.present();
  if (integral && fixed) verify(sim.stats());
  const prepareMs = Math.round(performance.now() - prepare);
  const gpu = engine.gpu(true);
  try {
    const warm = await frame();
    let t = warm;
    do {
      check();
      engine.draw();
      t = await frame();
    } while (t - warm < 1000);
    const start = t,
      distances = [],
      stalls = [];
    limiter.ready(start, targetFps);
    let lap = 0,
      advance = route(sim);
    let reads = gpu?.count;
    const intervals = [],
      cpu = [],
      gpuMs = [],
      calls = [];
    while (t - start < duration) {
      check();
      const elapsed = (t - start) / 1000;
      progress(level, Math.ceil(duration / 1000 - elapsed));
      const begin = performance.now();
      const restarting = Math.floor(elapsed / 8) > lap;
      if (restarting) {
        distances.push(sim.drive.state().distance);
        sim.reset(level, settings.population);
        advance = route(sim);
        lap = Math.floor(elapsed / 8);
      }
      advance(elapsed - 8 * lap);
      engine.draw();
      cpu.push(performance.now() - begin);
      calls.push(engine.calls());
      const next = targetFps ? await nextPresentation() : await frame();
      // Keep raw timestamps and separate the reset frame from the interval
      // that crossed a lap boundary. A long RAF gap alone cannot identify GPU cost.
      if (integral && next - t > 50) {
        stalls.push({
          startMs: Math.round(t - start),
          gapMs: +(next - t).toFixed(2),
          cpuMs: +cpu.at(-1).toFixed(2),
          calls: calls.at(-1),
          lap: lap + 1,
          restarting,
          distanceM: +sim.drive.state().distance.toFixed(2),
        });
      }
      if (next > t) intervals.push(next - t);
      t = next;
      // Babylon resolves timestamp queries asynchronously in nanoseconds.
      // Never repeat an old result or substitute a RAF interval.
      if (gpu && gpu.count !== reads) {
        reads = gpu.count;
        if (Number.isFinite(gpu.current) && gpu.current > 0) gpuMs.push(gpu.current / 1e6);
      }
    }
    check();
    const state = sim.stats();
    const { width, height, webgpu, triangles, player, cars, people, activeTiles } = state;
    if (integral && fixed) verify(state);
    distances.push(player.distance);
    const extra = integral
      ? {
          ...diagnostics(intervals, distances),
          targetFps,
          stalls,
          prepareMs,
          heapStart,
          heapEnd: memory(),
          endState: state,
        }
      : {};
    return {
      ...settings,
      engine: engine.name,
      webgpu,
      width,
      height,
      userAgent: navigator.userAgent,
      date: new Date().toISOString(),
      route: duration > 8000 ? 'Rivera → Solano López · 3 × 8 s' : 'Rivera → Solano López · 8 s',
      level,
      load: integral ? profiles[level].name : levels[level],
      ...extra,
      triangles,
      cars,
      people,
      activeTiles,
      distanceM: +player.distance.toFixed(2),
      ...summarize(intervals),
      cpu: timing(cpu),
      gpu: timing(gpuMs),
      drawCallsMean: Math.round(calls.reduce((a, b) => a + b, 0) / calls.length),
      intervalsMs: intervals,
    };
  } finally {
    engine.gpu(false);
  }
}
