// Sample actual delivered frames. Keep the RAF clock separate from clamped physics dt.
export function distribution(samples) {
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

// Count bursts before distribution sorts the intervals. The slowest
// percentile is averaged in milliseconds before converting to FPS.
export function pacing(intervals, cap) {
  if (!intervals.length) return null;
  let run = 0,
    longest = 0,
    over50 = 0,
    over100 = 0;
  for (const ms of intervals) {
    if (ms > 50) over50++;
    if (ms > 100) over100++;
    run = cap && ms > 1000 / cap + 1 ? run + 1 : 0;
    longest = Math.max(run, longest);
  }
  const tail = intervals
    .slice()
    .sort((a, b) => b - a)
    .slice(0, Math.ceil(intervals.length / 100));
  const total = tail.reduce((sum, ms) => sum + ms, 0);
  return {
    over50,
    over100,
    longestMissedRun: cap ? longest : null,
    low1Fps: total ? (1000 * tail.length) / total : null,
  };
}

export function recording(engine, cap, duration = 10000) {
  // RAF gaps follow the previous submission. Keep its workload rather
  // than attributing the wait to a frame that has not run yet.
  const slowFrames = [];
  const indices = [],
    streaming = [],
    uploads = [];
  let candidates = 0,
    rejected = 0,
    occluded = 0;
  let previousWork, previousFrame, pipelines;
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
    sample(now, submitMs, finish = false, simulationMs) {
      if (first === undefined) first = now;
      if (last !== undefined) intervals.push(now - last);
      if (engine.frameWork) {
        if (previousFrame && now - last > 50) {
          slowFrames.push({ ...previousFrame, intervalMs: now - last });
          slowFrames.sort((a, b) => b.intervalMs - a.intervalMs);
          slowFrames.length = Math.min(10, slowFrames.length);
        }
        const work = engine.frameWork();
        if (Number.isFinite(work.pipelines)) {
          pipelines ??= { created: 0, frames: [] };
          pipelines.created += work.pipelines;
          if (work.pipelines && pipelines.frames.length < 32)
            pipelines.frames.push({ frame: cpu.length, count: work.pipelines });
        }
        if (work.instances) {
          candidates += work.instances.candidates;
          rejected += work.instances.rejected;
          occluded += work.instances.occluded;
        }
        if (Number.isFinite(work.activeIndices)) indices.push(work.activeIndices);
        if (previousWork && Number.isFinite(work.streamMs)) {
          streaming.push(work.streamMs - previousWork.streamMs);
          uploads.push(work.uploadMs - previousWork.uploadMs);
        }
        previousFrame = {
          ...(pipelines ? { frame: cpu.length, pipelines: work.pipelines } : {}),
          ...(work.instances ? { instances: work.instances } : {}),
          ...(Number.isFinite(work.activeIndices) ? { activeIndices: work.activeIndices } : {}),
          ...(streaming.length
            ? {
                streamMs: streaming.at(-1),
                uploadMs: uploads.at(-1),
                refreshes: work.refreshes - previousWork.refreshes,
              }
            : {}),
          offsetMs: now - first,
          simulationMs,
          submitMs: simulationMs === undefined ? undefined : submitMs - simulationMs,
          calls: engine.calls(),
          reflectedMeshes: work.reflectedMeshes,
          queuedUploads: work.queuedUploads,
          uploads: previousWork ? work.uploadedTiles - previousWork.uploadedTiles : null,
          evictions: previousWork ? work.evictedTiles - previousWork.evictedTiles : null,
        };
        previousWork = work;
      }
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
        ...(pipelines ? { pipelines } : {}),
        ...(previousFrame ? { slowFrames } : {}),
        ...(indices.length ? { activeIndices: distribution(indices) } : {}),
        ...(streaming.length ? { streamMs: distribution(streaming), uploadMs: distribution(uploads) } : {}),
        ...(candidates ? { instances: { candidates, rejected, occluded } } : {}),
        elapsedMs,
        fps: (1000 * intervals.length) / elapsedMs,
        overBudget: cap ? intervals.filter((ms) => ms > 1000 / cap + 1).length : null,
        pacing: pacing(intervals, cap),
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
  if (settings.detailedPlay) graphics.film = state.film;
  return {
    graphics,
    motionAA: !!state.motionAA,
    ...(settings.solano !== undefined || settings.preparePipelines
      ? {
          preparation: state.preparation,
          mainSamples: state.mainSamples,
          postPasses: state.postPasses,
          sectorErrors: state.network?.errors,
          sectorPending: state.network?.pending,
        }
      : {}),
    ...(settings.volume || settings.detailedPlay
      ? {
          ...(settings.detailedPlay
            ? {
                riveraQuality: state.riveraQuality,
                architecture: state.architecture,
                riveraModels: state.riveraModels,
              }
            : {}),
          ...(settings.showcase
            ? { rigsLoaded: !!(state.civilian && state.resident), modelsLoaded: !!state.riveraModels }
            : {}),
          ...(settings.integratedBlock
            ? {
                fitted: state.fitted ?? null,
                room: state.storefront?.room ?? null,
              }
            : {}),
          sunMaps: state.sunMaps,
          shadowPasses: state.shadowPasses,
          baseRange: settings.baseRange,
          fullCasters: settings.fullCasters,
          sunMapSize: state.sunMapSize,
          bounceMs: state.bounceMs,
          nearbyBodies: { ...state.nearbyBodies },
          sectorErrors: state.network?.errors,
          sectorPending: state.network?.pending,
        }
      : {}),
    ...(settings.districtStudy || settings.detailedPlay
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
