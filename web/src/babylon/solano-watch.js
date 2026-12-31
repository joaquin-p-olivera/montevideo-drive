// The bus moves independently of the parked car. Capture the actual eye
// chosen by Play and keep the controlled body separate from camera offsets.
export function observedView(player, vehicle, bus, eye, inspection, angle) {
  const mode = bus ? 'bus' : player.mode;
  const camera = bus ? 'bus-' + angle : inspection ? 'inspection' : mode;
  return {
    mode,
    camera,
    vehicle: bus ? 'bus-' + bus.model : mode === 'drive' ? vehicle : null,
    x: bus ? bus.body.x : player.x,
    y: bus ? bus.body.y : player.y,
    eyeX: Math.round(eye[0] - 116),
    eyeY: Math.round(188 - eye[2]),
    eyeZ: Math.round(eye[1] + 15),
  };
}

// Free play has no fixed end. Retain bounded examples and totals, never
// inputs, saved state, or a continuous path through the city.
export function freePlayWatch() {
  let previous, previousWork, lastPipeline, failure, worst;
  let frames = 0,
    intervals = 0,
    elapsedMs = 0,
    over50 = 0,
    over100 = 0;
  // Aggregate only. The old >50 counter straddles a 60 Hz refresh
  // boundary, so separate one missed refresh from two or more.
  const cadence = {};
  const byView = {};
  const byWeather = {};
  function summarize(groups) {
    return Object.fromEntries(
      Object.entries(groups).map(([key, v]) => [
        key,
        { ...v, fps: v.elapsedMs ? (1000 * v.intervals) / v.elapsedMs : null },
      ])
    );
  }
  // Use the previous submission for weather too. Keep the original
  // byView buckets comparable even when switching between dry and wet.
  function record(groups, key, intervalMs) {
    const segment = (groups[key] ??= {
      intervals: 0,
      elapsedMs: 0,
      over60: 0,
      over100: 0,
      maxMs: 0,
      submitMsTotal: 0,
      simulationMsTotal: 0,
      indices: 0,
      calls: 0,
      reflectedFrames: 0,
    });
    segment.intervals++;
    segment.elapsedMs += intervalMs;
    if (intervalMs > 60) segment.over60++;
    if (intervalMs > 100) segment.over100++;
    segment.maxMs = Math.max(segment.maxMs, intervalMs);
    segment.submitMsTotal += previous.submitMs;
    segment.simulationMsTotal += previous.simulationMs;
    segment.indices += previous.activeIndices ?? 0;
    segment.calls += previousWork.calls ?? 0;
    if (previous.reflectedMeshes > 0) segment.reflectedFrames++;
  }
  const viewChanges = [];
  let transition;
  // Timestamp reads are delayed and can skip submissions. Aggregate only
  // new samples, without attributing them to the current simulation step.
  const gpu = { samples: 0, totalMs: 0, overBudget: 0, maxMs: 0 };
  const render = {
    samples: 0,
    indices: 0,
    calls: 0,
    candidates: 0,
    rejected: 0,
    staticCandidates: 0,
    staticRejected: 0,
  };
  const gaps = [];
  const bursts = [];
  const droneReturns = [];
  const lightChanges = [];
  let lastReturn, lightChange;
  // The optional heap estimate is sampled sparsely, outside normal Play.
  // Retain the start and at most the last 30 minutes of active play.
  const memory = [];
  let lastSample = -Infinity;
  const pipelines = { created: 0, frames: 0, examples: [] };
  return {
    reset() {
      previous = previousWork = lastPipeline = lastReturn = lightChange = transition = undefined;
    },
    sample(now, simulationMs, submitMs, work, state, start = now) {
      const delta = (key) =>
        previousWork && Number.isFinite(work[key]) && Number.isFinite(previousWork[key])
          ? work[key] - previousWork[key]
          : null;
      if (Number.isFinite(work.gpuMs) && work.gpuMs > 0) {
        gpu.samples++;
        gpu.totalMs += work.gpuMs;
        if (work.gpuMs > 1000 / 30) gpu.overBudget++;
        gpu.maxMs = Math.max(gpu.maxMs, work.gpuMs);
      }
      if (Number.isFinite(work.calls) && Number.isFinite(work.activeIndices)) {
        render.samples++;
        render.indices += work.activeIndices;
        render.calls += work.calls;
        render.candidates += work.instances?.candidates ?? 0;
        render.rejected += work.instances?.rejected ?? 0;
        render.staticCandidates += work.staticInstances?.candidates ?? 0;
        render.staticRejected += work.staticInstances?.rejected ?? 0;
      }
      const current = {
        frame: frames++,
        now,
        mode: state.mode,
        vehicle: state.vehicle,
        camera: state.camera,
        eyeX: state.eyeX,
        eyeY: state.eyeY,
        eyeZ: state.eyeZ,
        hour: work.hour,
        night: work.night,
        weather: work.weather,
        x: Math.round(state.x),
        y: Math.round(state.y),
        callbackDelayMs: start - now,
        simulationMs,
        submitMs,
        pipelines: work.pipelines,
        pipelineDetail: work.pipelineDetail,
        bindingCreations: delta('bindGroupCreationsSinceReset'),
        queuedUploads: work.queuedUploads,
        queuedReleases: work.queuedReleases,
        uploads: delta('uploadedTiles'),
        evictions: delta('evictedTiles'),
        streamMs: delta('streamMs'),
        uploadMs: delta('uploadMs'),
        reflectedMeshes: work.reflectedMeshes,
        activeIndices: work.activeIndices,
        bindGroupResets: work.bindGroupResets,
        bindGroupRotations: work.bindGroupRotations,
      };
      if (previous) {
        const intervalMs = now - previous.now;
        const changed = previous.vehicle !== current.vehicle || previous.camera !== current.camera;
        const viewDistance = Math.round(
          Math.hypot(
            (current.eyeX ?? current.x) - (previous.eyeX ?? previous.x),
            (current.eyeY ?? current.y) - (previous.eyeY ?? previous.y),
            (current.eyeZ ?? 0) - (previous.eyeZ ?? 0)
          )
        );
        if (changed) {
          transition = {
            frame: current.frame,
            elapsedMs: elapsedMs + intervalMs,
            from: previous.vehicle ?? previous.mode,
            to: current.vehicle ?? current.mode,
            fromCamera: previous.camera,
            toCamera: current.camera,
            viewDistance,
            uploads: current.uploads,
            evictions: current.evictions,
            streamMs: current.streamMs,
            reused: work.reused,
            reservedBytes: work.landingBytes,
            intervalsMs: [],
          };
          if (viewChanges.length === 16) viewChanges.shift();
          viewChanges.push(transition);
        }
        // Input handlers can force an extra presentation between samples.
        // Keep both sides, even if the RAF gap itself stays below 100 ms.
        if (current.uploads >= 32 || current.evictions >= 32 || current.streamMs >= 8) {
          bursts.push({
            frame: current.frame,
            mode: current.mode,
            previousMode: previous.mode,
            vehicle: current.vehicle,
            previousVehicle: previous.vehicle,
            camera: current.camera,
            viewDistance,
            distance: Math.round(Math.hypot(current.x - previous.x, current.y - previous.y)),
            intervalMs,
            uploads: current.uploads,
            evictions: current.evictions,
            streamMs: current.streamMs,
            uploadMs: current.uploadMs,
            queuedReleases: current.queuedReleases,
          });
          bursts.sort((a, b) => b.streamMs - a.streamMs);
          if (bursts.length > 12) bursts.length = 12;
        }
        // The interval follows the previous submission. Keep the following
        // callback too: a blocked main thread can start it late.
        // Keep the transition plus the next eight intervals. A delayed
        // stall may arrive several callbacks after the first night draw.
        // Never remove these intervals from the overall FPS or gap totals.
        if (Math.abs(previous.hour - current.hour) >= 1) {
          lightChange = {
            frame: current.frame,
            from: previous.hour,
            to: current.hour,
            intervalsMs: [],
            pipelines: 0,
            draws: [],
          };
          if (lightChanges.length === 8) lightChanges.shift();
          lightChanges.push(lightChange);
        }
        // Attribute the interval to the submission that preceded it.
        // Keep abrupt changes separate without altering the overall FPS.
        // Separate the switch and its first two presentations from steady
        // driving, while retaining every interval in the global totals.
        if (previous.camera) {
          const phase = previous.night ? 'night' : 'day';
          const key = lightChange
            ? 'lightingChange'
            : transition
              ? 'viewChange'
              : [previous.vehicle ?? previous.mode, previous.camera, phase].join('/');
          record(byView, key, intervalMs);
          if (previous.weather) record(byWeather, phase + '/' + previous.weather, intervalMs);
        }
        if (transition) {
          transition.intervalsMs.push(intervalMs);
          if (transition.intervalsMs.length === 3) transition = undefined;
        }
        const bucket = lightChange
          ? 'lightingChange'
          : previous.mode === 'bus'
            ? 'bus'
            : previous.mode !== 'drive'
              ? 'other'
              : previous.uploads == null
                ? 'driveUnknown'
                : previous.uploads > 0
                  ? 'driveUploading'
                  : 'driveResident';
        const group = (cadence[bucket] ??= {
          intervals: 0,
          elapsedMs: 0,
          over40: 0,
          over60: 0,
          maxMs: 0,
          submitMsTotal: 0,
          uploadMsTotal: 0,
        });
        group.intervals++;
        group.elapsedMs += intervalMs;
        group.submitMsTotal += previous.submitMs;
        group.uploadMsTotal += previous.uploadMs ?? 0;
        if (intervalMs > 40) group.over40++;
        if (intervalMs > 60) group.over60++;
        group.maxMs = Math.max(group.maxMs, intervalMs);
        if (lightChange) {
          lightChange.intervalsMs.push(intervalMs);
          lightChange.pipelines += current.pipelines ?? 0;
          if (current.pipelineDetail?.draws && lightChange.draws.length < 12)
            lightChange.draws.push(...current.pipelineDetail.draws.slice(0, 12 - lightChange.draws.length));
          if (lightChange.intervalsMs.length === 9) lightChange = undefined;
        }
        // A key event can switch camera and upload resources between RAFs.
        // Report both surrounding intervals, including smooth returns.
        if (lastReturn) {
          lastReturn.afterMs = intervalMs;
          lastReturn = undefined;
        }
        if (previous.mode === 'drone' && current.mode !== 'drone') {
          lastReturn = {
            frame: current.frame,
            mode: current.mode,
            beforeMs: intervalMs,
            reservedBytes: previousWork.landingBytes,
            reused: work.reused,
            uploads: current.uploads,
            evictions: current.evictions,
            streamMs: current.streamMs,
            uploadMs: current.uploadMs,
          };
          if (droneReturns.length >= 12) droneReturns.shift();
          droneReturns.push(lastReturn);
        }
        intervals++;
        elapsedMs += intervalMs;
        if (intervalMs > 50) over50++;
        if (!worst || intervalMs > worst.intervalMs || intervalMs > 100) {
          const entry = { ...previous, intervalMs, next: current };
          if (!worst || intervalMs > worst.intervalMs) worst = entry;
          if (lastPipeline && previous.frame - lastPipeline.frame <= 3) entry.recentPipeline = lastPipeline;
          if (intervalMs > 100) {
            over100++;
            gaps.push(entry);
            gaps.sort((a, b) => b.intervalMs - a.intervalMs);
            gaps.length = Math.min(gaps.length, 12);
          }
        }
      }
      if (elapsedMs - lastSample >= 10000 && Number.isFinite(work.residentBytes)) {
        lastSample = elapsedMs;
        if (memory.length >= 181) memory.splice(1, 1);
        memory.push({
          elapsedMs,
          jsHeapBytes: performance.memory?.usedJSHeapSize ?? null,
          jsHeapCapacityBytes: performance.memory?.totalJSHeapSize ?? null,
          meshes: work.meshes,
          geometries: work.geometries,
          textures: work.textures,
          residentTiles: work.residentTiles,
          sourceGeometryBytes: work.sourceGeometryBytes,
          residentSectorBytes: work.residentBytes,
          uploadedTiles: work.uploadedTiles,
          evictedTiles: work.evictedTiles,
          bindGroupCreationsSinceReset: work.bindGroupCreationsSinceReset,
          bindGroupResets: work.bindGroupResets,
          bindGroupRotations: work.bindGroupRotations,
        });
      }
      if (work.pipelines > 0) {
        lastPipeline = current;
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
        memory,
        worst,
        gaps,
        bursts,
        droneReturns,
        lightChanges,
        cadence,
        viewChanges,
        byView: summarize(byView),
        byWeather: summarize(byWeather),
        gpuScene: gpu.samples ? { ...gpu, meanMs: gpu.totalMs / gpu.samples } : null,
        render: render.samples
          ? {
              ...render,
              meanIndices: render.indices / render.samples,
              meanCalls: render.calls / render.samples,
            }
          : null,
        lastFrame: previous,
        failure,
      };
    },
  };
}
