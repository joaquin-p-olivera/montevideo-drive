import { WebGPUCacheBindGroups } from '@babylonjs/core/Engines/WebGPU/webgpuCacheBindGroups.js';
import { studyBindings } from './solano-preparation.js';

export function presentationPrime(signal, render) {
  return () => {
    // A frame may resolve just before recovery aborts the next pass.
    signal?.throwIfAborted();
    render();
  };
}

// Babylon 9 can skip a draw while its pipeline compiles. Allow this only
// behind loading. The visible scene, including its first checked frame,
// always uses normal synchronous draws for any remaining variants.
export async function prepareHidden(
  engine,
  render,
  passes,
  nextFrame = () => new Promise(requestAnimationFrame)
) {
  const previous = engine.asynchronousPipelineCreation;
  const parallel = previous === false && typeof engine.areAllEffectsReady === 'function';
  const deadline = performance.now() + 85000;
  try {
    if (parallel) engine.asynchronousPipelineCreation = true;
    for (let i = 0; i < passes; i++) {
      render();
      do {
        await nextFrame();
        if (performance.now() > deadline) throw Error('Se agotó el tiempo de preparación de WebGPU.');
      } while (parallel && !engine.areAllEffectsReady());
    }
  } finally {
    if (parallel) engine.asynchronousPipelineCreation = previous;
  }
  return parallel;
}

// Babylon 9.40 uses one numeric binding trie for the entire device. The
// keys outlive evicted buffers. Keep the native lookup and all its keys,
// but give each mesh buffer (or draw context) a weakly owned root. Bound
// the variants per owner, so a change cannot flush unrelated draws.
export function playBindings(engine, cache = WebGPUCacheBindGroups) {
  const local = engine._cacheBindGroups;
  if (!cache._Cache?.values || typeof local?.getBindGroups !== 'function') return studyBindings(cache);
  const original = local.getBindGroups;
  const contexts = new WeakMap();
  let rotations = 0,
    resets = 0,
    last = cache.NumBindGroupsCreatedTotal;
  function scoped(pipeline, draw, material) {
    if (!material.isDirty && !draw.isDirty(material.updateId))
      return original.call(this, pipeline, draw, material);
    const owner = draw.buffers?.Mesh ?? draw;
    let entry = contexts.get(owner);
    if (!entry || entry.count >= 12) {
      if (entry) rotations++;
      entry = { values: {}, count: 0 };
      contexts.set(owner, entry);
    }
    // This lookup is synchronous. Don't share our root with any other
    // Babylon scene, including on a validation error or nested render.
    const root = cache._Cache;
    const before = cache.NumBindGroupsCreatedTotal;
    cache._Cache = entry;
    try {
      return original.call(this, pipeline, draw, material);
    } finally {
      cache._Cache = root;
      entry.count += cache.NumBindGroupsCreatedTotal - before;
    }
  }
  local.getBindGroups = scoped;
  engine.onDisposeObservable.addOnce(() => {
    if (local.getBindGroups === scoped) local.getBindGroups = original;
  });
  return {
    afterFrame() {
      const total = cache.NumBindGroupsCreatedTotal;
      if (total < last) resets++;
      last = total;
    },
    stats: () => ({
      bindGroupResets: resets,
      bindGroupRotations: rotations,
      bindGroupCreationsSinceReset: cache.NumBindGroupsCreatedTotal,
    }),
  };
}

// Opt-in Play report only. A new pipeline can stall presentation several
// frames after submission. Sample completion without blocking simulation.
// This includes queued work and callback delay, not pure GPU execution.
export function pipelineProbe(scene, counters, queue) {
  let before,
    draws,
    sampled = 0;
  const first = scene._beforeRenderingMeshStage;
  const last = scene._afterRenderingMeshStage;
  if (first?.registerStep && last?.registerStep) {
    first.registerStep(0, scene, () => {
      before = counters.NumCacheMiss;
    });
    last.registerStep(0, scene, (mesh) => {
      const misses = counters.NumCacheMiss - before;
      if (misses > 0 && (draws?.length ?? 0) < 8)
        (draws ??= []).push({ mesh: mesh.name.slice(0, 80), misses });
    });
  }
  return {
    begin() {
      draws = undefined;
    },
    read() {
      if (!counters.NumPipelineCreationLastFrame) return;
      const result = { draws: draws ?? [] };
      // Keep tagging late draws even after the budget of asynchronous
      // completion probes. Dusk can occur minutes after starting to drive.
      if (sampled >= 12) return result;
      sampled++;
      if (queue?.onSubmittedWorkDone) {
        const start = performance.now();
        queue.onSubmittedWorkDone().then(
          () => {
            result.queueCallbackMs = performance.now() - start;
          },
          () => {
            result.queueFailed = true;
          }
        );
      }
      return result;
    },
  };
}
