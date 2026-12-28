// Free play has no fixed start or finish. Keep only the worst gaps and
// the last completed frame, never input events, a saved game or a full path.
export function freePlayWatch() {
  let previous,
    failure,
    frames = 0;
  const gaps = [];
  return {
    reset() {
      previous = undefined;
    },
    sample(now, simulationMs, submitMs, work, state) {
      if (previous && now - previous.now > 100) {
        gaps.push({ ...previous, intervalMs: now - previous.now });
        gaps.sort((a, b) => b.intervalMs - a.intervalMs);
        gaps.length = Math.min(gaps.length, 12);
      }
      previous = {
        frame: frames++,
        now,
        mode: state.mode,
        x: Math.round(state.x),
        y: Math.round(state.y),
        simulationMs,
        submitMs,
        pipelines: work.pipelines,
        queuedUploads: work.queuedUploads,
        reflectedMeshes: work.reflectedMeshes,
        activeIndices: work.activeIndices,
      };
    },
    fail(stage, error) {
      failure = { stage, message: String(error?.message ?? error).slice(0, 240) };
    },
    report() {
      return { frames, gaps, lastFrame: previous, failure };
    },
  };
}
