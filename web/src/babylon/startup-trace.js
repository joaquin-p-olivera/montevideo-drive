// All marks use this navigation's performance clock, like play.readyMs.
// Never infer a cache hit, CPU decode, GPU duration or compositor presentation.
export function startupTrace(params, webgl, env = globalThis) {
  if (params.has('test') || params.get('diagnostico') !== '1' || params.get('startup') !== '1') return;
  const families = new Set(['apartments', 'windows', 'entrances', 'balconies', 'stops', 'bins', 'trees']);
  const now = () => env.performance.now();
  const marks = {};
  const batches = [];
  const passes = [];
  const resources = {};
  let observer,
    closed = false,
    stopped = false,
    limited = false,
    count = 0;
  let source = 'unavailable';

  function collect(entries) {
    if (closed) return;
    for (const row of entries) {
      if (count === 384) {
        limited = true;
        break;
      }
      if (typeof row.name !== 'string') continue;
      const path = row.name.split(/[?#]/, 1)[0];
      if (!path.includes('/babylon/solano-ktx2/') && !path.includes('/models/buceo/solano/')) continue;
      const kind = path.includes('/codec/') ? 'codec' : /\.(glb|png|ktx2)$/.exec(path)?.[1];
      if (!kind || !Number.isFinite(row.duration) || !Number.isFinite(row.responseEnd)) continue;
      count++;
      const summary = (resources[kind] ??= {
        count: 0,
        durationSumMs: 0,
        maxMs: 0,
        transferBytes: 0,
        unknownOrZero: 0,
      });
      summary.count++;
      summary.durationSumMs += row.duration;
      summary.maxMs = Math.max(summary.maxMs, row.duration);
      if (Number.isFinite(row.transferSize) && row.transferSize > 0)
        summary.transferBytes += row.transferSize;
      else summary.unknownOrZero++;
      // Count completions, not request ownership. Prefetch and import can overlap.
      for (const batch of batches) {
        if (row.responseEnd >= batch.startMs && row.responseEnd <= (batch.importEndMs ?? Infinity)) {
          batch.responses++;
          batch.maxResponseDurationMs = Math.max(batch.maxResponseDurationMs, row.duration);
          break;
        }
      }
    }
  }

  try {
    observer = new env.PerformanceObserver((list, _, options) => {
      if (options?.droppedEntriesCount) limited = true;
      collect(list.getEntries());
    });
    observer.observe({ type: 'resource' });
    source = 'observer';
  } catch {
    observer?.disconnect();
    observer = null;
  }

  return {
    mark(name, time) {
      if (!stopped) marks[name] ??= time ?? now();
    },
    batch(files, offset, width) {
      if (stopped) return;
      if (batches.length === 16) {
        limited = true;
        return;
      }
      const group = files.slice(offset, offset + width);
      const kinds = group.map((file) => String(file).split('/', 1)[0]).filter((name) => families.has(name));
      const row = {
        size: group.length,
        families: [...new Set(kinds)],
        startMs: now(),
        responses: 0,
        maxResponseDurationMs: 0,
      };
      batches.push(row);
      return {
        imported() {
          row.importEndMs = now();
        },
        applied() {
          row.applyEndMs = now();
        },
      };
    },
    pass() {
      if (stopped || passes.length === 2) return;
      const row = { startMs: now() };
      passes.push(row);
      return () => {
        row.drawEndMs = now();
      };
    },
    closeResources() {
      if (closed) return;
      try {
        if (observer) collect(observer.takeRecords());
        else if (env.performance.getEntriesByType) {
          source = 'snapshot';
          collect(env.performance.getEntriesByType('resource'));
        }
      } catch {
        limited = true;
      } finally {
        closed = true;
        observer?.disconnect();
        observer = null;
      }
    },
    finish(readyMs) {
      if (stopped) return;
      this.closeResources();
      marks.ready = readyMs;
      stopped = true;
    },
    report() {
      return {
        version: 1,
        backend: webgl ? 'WebGL 2' : 'WebGPU',
        scope: 'current-navigation-ms',
        marks,
        batches,
        passes,
        limited,
        solanoResources: { source, groups: resources },
      };
    },
  };
}
