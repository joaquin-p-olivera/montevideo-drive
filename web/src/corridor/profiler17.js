import { GpuTimers } from '../diagnostics.js';

// Keep at most one GPU frame in flight. All pass queries belong to that
// frame, or the entire sample is discarded (including on a disjoint).
export function profiler17(renderer) {
  const info = renderer.info;
  const autoReset = info.autoReset;
  info.autoReset = false;
  let timer,
    sampling = false,
    tick = 0,
    start = 0,
    cpu = {},
    gpu = null,
    timings = {};
  try {
    timer = new GpuTimers(renderer.getContext());
  } catch {
    /* WebGL timers can be denied. CPU measurements remain valid. */
  }

  function clear() {
    sampling = false;
    try {
      timer?.clear();
    } catch {
      timer = null;
    }
  }
  function poll() {
    gpu = null;
    if (!timer?.ext) return;
    if (timer.pending.length) {
      timer.poll(); // Only reads GPU results when QUERY_RESULT_AVAILABLE.
      if (timer.pending.length) return;
      const sample = timer.last;
      timer.last = {};
      if (Number.isFinite(sample.color) && Object.values(sample).every((t) => Number.isFinite(t) && t >= 0))
        gpu = sample;
    }
    sampling = tick % 5 === 0;
  }
  function begin() {
    if (sampling) clear(); // A render aborted before end().
    try {
      poll();
    } catch {
      clear();
    }
    tick++;
    info.reset();
    cpu = {};
    start = performance.now();
  }
  function measure(name, fn) {
    // Consecutive AA subpasses share one GPU query. CPU work outside
    // measure() still contributes to the total submission time.
    if (sampling && timer.active?.name !== name) {
      try {
        timer.end();
        if (Object.hasOwn(cpu, name))
          clear(); // Don't overwrite a previous pass.
        else {
          timer.begin(name);
          if (!timer.active) clear(); // Unsupported or out of queries.
        }
      } catch {
        clear();
      }
    }
    const before = performance.now();
    try {
      return fn();
    } finally {
      cpu[name] = (cpu[name] ?? 0) + (performance.now() - before);
      if (sampling && name !== 'aa') {
        try {
          timer.end();
        } catch {
          clear();
        }
      }
    }
  }
  function onTiming(phase, ms, task) {
    if (!Number.isFinite(ms) || ms < 0) return;
    // Async fetch/decode can finish between two frames. Keep those timings
    // until the next end(), including the slowest layer key in each phase.
    const t = (timings[phase] ??= { count: 0, total: 0, max: 0, key: null });
    t.count++;
    t.total += ms;
    if (t.max <= ms) {
      t.max = ms;
      t.key = task?.key ?? null;
    }
  }
  function end() {
    if (sampling) {
      try {
        timer.end();
      } catch {
        clear();
      }
      sampling = false;
    }
    const { width, height } = renderer.domElement;
    const { calls: draws, triangles } = info.render;
    const gpuMs = gpu ? Object.values(gpu).reduce((sum, t) => sum + t, 0) : null;
    const sample = {
      cpuMs: performance.now() - start,
      cpu,
      gpu,
      gpuMs,
      width,
      height,
      draws,
      triangles,
      timings,
    };
    timings = {};
    gpu = null;
    return sample;
  }
  function reset() {
    clear();
    timings = {};
    gpu = null;
    tick = 0;
  }
  function dispose() {
    reset();
    timer = null;
    info.autoReset = autoReset;
  }
  return { measure, begin, end, onTiming, dispose, reset };
}
