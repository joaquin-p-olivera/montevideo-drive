import { GpuTimers } from '../diagnostics.js';

// One outstanding sample at most. Using an odd stride avoids measuring just
// one half of a workload alternating between even and odd frames.
const STRIDE = 5;

function elapsedTimer(renderer, record) {
  const timer = new GpuTimers(renderer.getContext());
  if (!timer.ext) return null;
  function poll() {
    timer.poll(); // Only reads available results, discards pending disjoint queries.
    if ('frame' in timer.last) {
      record(timer.last.frame);
      delete timer.last.frame;
    }
  }
  return {
    method: 'webgl-time-elapsed',
    begin() {
      poll();
      if (!timer.pending.length) timer.begin('frame');
    },
    end() {
      timer.end();
    },
    finish: poll,
    dispose() {
      timer.clear();
    },
  };
}

function passTimer(renderer, record) {
  const gpu = renderer.backend;
  if (
    !gpu?.isWebGPUBackend ||
    !gpu.device?.features?.has('timestamp-query') ||
    gpu.trackTimestamp !== false ||
    !gpu.getTimestampFrames ||
    !renderer.resolveTimestampsAsync
  )
    return null;

  // Three r187 requests all available adapter features at init. Enable writes
  // only for the sampled render, never warm-up or frames during async readback.
  let pending;
  return {
    method: 'webgpu-render-passes',
    begin() {
      if (!pending) gpu.trackTimestamp = true;
    },
    end() {
      if (!gpu.trackTimestamp) return;
      try {
        const before = gpu.getTimestampFrames('render');
        pending = renderer
          .resolveTimestampsAsync('render')
          .then((ms) => {
            // r187 can return the previous value when readback fails. A fresh
            // successful decode replaces the frame list even if its ID repeats.
            const frames = gpu.getTimestampFrames('render');
            if (before !== frames && frames.length === 1) record(ms);
          })
          .catch(() => {})
          .finally(() => {
            pending = null;
          });
      } finally {
        gpu.trackTimestamp = false;
      }
    },
    async finish() {
      if (!pending) return;
      let id;
      const timeout = new Promise((resolve) => {
        id = setTimeout(resolve, 200);
      });
      await Promise.race([pending, timeout]);
      clearTimeout(id);
    },
    dispose() {
      gpu.trackTimestamp = false;
    },
  };
}

// Wrap only the timed calls to render(). The WebGL elapsed interval and the
// sum of WebGPU render passes have different scope. Neither measures energy.
export function gpuTime(renderer, backend) {
  const values = [];
  let frame = 0,
    selected = false,
    stopped = false,
    timer;
  function record(ms) {
    if (!stopped && Number.isFinite(ms) && ms > 0) values.push(ms);
  }
  function dispose() {
    if (stopped) return;
    stopped = true;
    try {
      timer?.dispose();
    } catch {
      /* Context lost. */
    }
  }
  try {
    if (backend === 'webgl') timer = elapsedTimer(renderer, record);
    if (backend === 'webgpu') timer = passTimer(renderer, record);
  } catch {
    /* The browser can deny access to timer queries. */
  }
  return {
    begin() {
      if (!timer || stopped || selected || frame++ % STRIDE) return;
      selected = true;
      try {
        timer.begin();
      } catch {
        dispose();
      }
    },
    end() {
      if (!selected || stopped) return;
      selected = false;
      try {
        timer.end();
      } catch {
        dispose();
      }
    },
    async result() {
      if (!stopped && timer) {
        try {
          await timer.finish();
        } catch {
          /* Keep completed readings only. */
        }
      }
      dispose();
      const samples = values.length;
      values.sort((a, b) => a - b);
      return {
        method: timer?.method ?? null,
        samples,
        meanMs: samples ? values.reduce((sum, ms) => sum + ms, 0) / samples : null,
        p95Ms: samples ? values[Math.ceil(samples * 0.95) - 1] : null,
      };
    },
    dispose,
  };
}
