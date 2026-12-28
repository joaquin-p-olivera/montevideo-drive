// Free play has no fixed end. Retain bounded examples and totals, never
// inputs, saved state, or a continuous path through the city.
export function freePlayWatch() {
  let previous, previousWork, failure, worst;
  let frames = 0,
    intervals = 0,
    elapsedMs = 0,
    over50 = 0,
    over100 = 0;
  const gaps = [];
  const pipelines = { created: 0, frames: 0, examples: [] };
  return {
    reset() {
      previous = previousWork = undefined;
    },
    sample(now, simulationMs, submitMs, work, state, start = now) {
      const delta = (key) =>
        previousWork && Number.isFinite(work[key]) && Number.isFinite(previousWork[key])
          ? work[key] - previousWork[key]
          : null;
      const current = {
        frame: frames++,
        now,
        mode: state.mode,
        x: Math.round(state.x),
        y: Math.round(state.y),
        callbackDelayMs: start - now,
        simulationMs,
        submitMs,
        pipelines: work.pipelines,
        queuedUploads: work.queuedUploads,
        uploads: delta('uploadedTiles'),
        evictions: delta('evictedTiles'),
        streamMs: delta('streamMs'),
        uploadMs: delta('uploadMs'),
        reflectedMeshes: work.reflectedMeshes,
        activeIndices: work.activeIndices,
      };
      if (previous) {
        // The interval follows the previous submission. Keep the following
        // callback too: a blocked main thread can start it late.
        const intervalMs = now - previous.now;
        intervals++;
        elapsedMs += intervalMs;
        if (intervalMs > 50) over50++;
        if (!worst || intervalMs > worst.intervalMs || intervalMs > 100) {
          const entry = { ...previous, intervalMs, next: current };
          if (!worst || intervalMs > worst.intervalMs) worst = entry;
          if (intervalMs > 100) {
            over100++;
            gaps.push(entry);
            gaps.sort((a, b) => b.intervalMs - a.intervalMs);
            gaps.length = Math.min(gaps.length, 12);
          }
        }
      }
      if (work.pipelines > 0) {
        pipelines.created += work.pipelines;
        pipelines.frames++;
        if (pipelines.examples.length < 12) pipelines.examples.push(current);
      }
      previous = current;
      previousWork = work;
    },
    fail(stage, error) {
      failure = { stage, message: String(error?.message ?? error).slice(0, 240) };
    },
    report() {
      const fps = elapsedMs ? (1000 * intervals) / elapsedMs : null;
      return {
        frames,
        intervals,
        elapsedMs,
        fps,
        over50,
        over100,
        pipelines,
        worst,
        gaps,
        lastFrame: previous,
        failure,
      };
    },
  };
}
