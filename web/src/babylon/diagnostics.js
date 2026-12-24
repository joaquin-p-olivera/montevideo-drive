// Sample actual delivered frames. Keep the RAF clock separate from clamped physics dt.
function distribution(samples) {
  if (!samples.length) return null;
  samples.sort((a, b) => a - b);
  const percentile = (q) => samples[Math.ceil(samples.length * q) - 1];
  return {
    count: samples.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
    max: samples.at(-1),
  };
}

export function recording(engine, cap, duration = 10000) {
  const gpu = engine.gpu(true);
  let reads = gpu?.count,
    first,
    last;
  const intervals = [],
    cpu = [],
    times = [],
    calls = [];
  return {
    stop: () => engine.gpu(false),
    sample(now, submitMs, finish = false) {
      if (first === undefined) first = now;
      if (last !== undefined) intervals.push(now - last);
      last = now;
      cpu.push(submitMs);
      calls.push(engine.calls());
      if (gpu && reads !== gpu.count) {
        reads = gpu.count;
        if (Number.isFinite(gpu.current) && gpu.current > 0) times.push(gpu.current / 1e6);
      }
      const elapsedMs = now - first;
      if (!finish && elapsedMs < duration) return null;
      return {
        elapsedMs,
        fps: (1000 * intervals.length) / elapsedMs,
        overBudget: cap ? intervals.filter((ms) => ms > 1000 / cap + 1).length : null,
        frameMs: distribution(intervals),
        simulationAndSubmitMs: distribution(cpu),
        gpuMs: distribution(times),
        drawCalls: distribution(calls),
      };
    },
  };
}

// Export only rendering counters, never the session, save slot or route.
export function snapshot(sim, settings) {
  const state = sim.stats();
  const { width, height, indices, meshCount, textures, residentBytes, activeTiles, cars, people, webgpu } =
    state;
  const { session, ...graphics } = settings;
  return {
    graphics,
    ...(settings.districtStudy
      ? {
          districtReady: state.districtReady,
          districtSedans: state.districtSedans,
          districtVans: state.districtVans,
          districtWalkers: state.districtWalkers,
        }
      : {}),
    cap: session.cap,
    level: session.level,
    mode: sim.explore.state().mode,
    width,
    height,
    webgpu,
    indices,
    meshCount,
    textures,
    activeTiles,
    cars,
    people,
    residentSectorBytes: residentBytes,
    jsHeapBytes: performance.memory?.usedJSHeapSize ?? null,
  };
}
