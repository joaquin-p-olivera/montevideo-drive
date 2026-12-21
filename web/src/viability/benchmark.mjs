const WARMUP_MS = 3000;
const ROUTE_MS = 30000;

// Intervals between animation callbacks include browser scheduling, display
// refresh and rendering pressure. They are not GPU timings or energy readings.
function summarize(intervals, seconds) {
  intervals.sort((a, b) => a - b);
  const frames = intervals.length;
  const percentile = (p) => intervals[Math.ceil(p * frames) - 1];
  return {
    fps: frames / seconds,
    frames,
    seconds,
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
    maxMs: intervals.at(-1),
    over35Pct: (100 * intervals.filter((ms) => ms > 35).length) / frames,
    stalls70: intervals.filter((ms) => ms >= 70).length,
  };
}

// Both renderers drive the same uncapped route by elapsed time, never by
// frame number. Warm the route at 10x, then restart at exactly t = 0.
export async function benchmark({ render, signal, laps = 1, onLap, gpu, onProgress = () => {} }) {
  if (!Number.isInteger(laps) || laps < 1 || laps > 30) throw RangeError('Cantidad de vueltas inválida');
  const duration = ROUTE_MS * laps;
  return new Promise((resolve, reject) => {
    const intervals = [],
      splits = [];
    let firstFrame = 0,
      lapStart = 0;
    let warmupStart,
      start,
      previous,
      request,
      done = false;

    function cleanup() {
      done = true;
      cancelAnimationFrame(request);
      signal?.removeEventListener('abort', abort);
      document.removeEventListener('visibilitychange', checkVisibility);
    }
    function abort() {
      cleanup();
      reject(signal.reason);
    }
    function checkVisibility() {
      if (document.hidden) {
        cleanup();
        reject(new DOMException('Prueba interrumpida al ocultar la pestaña.', 'AbortError'));
      }
    }
    function tick(now) {
      try {
        warmupStart ??= now;
        const warmup = now - warmupStart;
        if (warmup < WARMUP_MS) {
          render(((warmup / WARMUP_MS) * ROUTE_MS) / 1000);
          onProgress(warmup / (WARMUP_MS + duration));
        } else {
          start ??= now;
          const elapsed = now - start;
          if (previous !== undefined) intervals.push(now - previous);
          previous = now;
          // Include the entire interval that crosses the finish, even if it
          // contains a stall. Don't render a frame with no following sample.
          if (laps > 1 && elapsed >= (splits.length + 1) * ROUTE_MS) {
            splits.push({
              ...summarize(intervals.slice(firstFrame), (elapsed - lapStart) / 1000),
              ...onLap?.(),
            });
            firstFrame = intervals.length;
            lapStart = elapsed;
          }
          if (elapsed >= duration) {
            onProgress(1);
            cleanup();
            const result = summarize(intervals, elapsed / 1000);
            if (laps > 1) result.laps = splits;
            resolve(result);
            return;
          }
          gpu?.begin();
          try {
            render((elapsed % ROUTE_MS) / 1000);
          } finally {
            gpu?.end();
          }
          onProgress((WARMUP_MS + elapsed) / (WARMUP_MS + duration));
        }
        if (!done) request = requestAnimationFrame(tick);
      } catch (error) {
        cleanup();
        reject(error);
      }
    }

    if (signal?.aborted) return abort();
    if (document.hidden) return checkVisibility();
    signal?.addEventListener('abort', abort);
    // Hidden tabs can stop receiving callbacks entirely.
    document.addEventListener('visibilitychange', checkVisibility);
    request = requestAnimationFrame(tick);
  });
}
