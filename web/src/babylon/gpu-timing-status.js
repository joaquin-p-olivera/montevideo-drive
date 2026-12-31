// Observe the existing Play timer only. Never request a feature or poll a counter.
export function gpuTimingStatus() {
  const data = {
    adapterSupported: null,
    deviceEnabled: null,
    timerQuery: null,
    startRequested: false,
    counterAvailable: null,
    stopCount: 0,
    counterAdvances: 0,
    positive: 0,
    zero: 0,
    invalid: 0,
    errorCode: null,
  };
  function feature(engine, key) {
    try {
      const features = engine[key];
      return Array.isArray(features) ? features.includes('timestamp-query') : null;
    } catch {
      // Never serialize driver exceptions, adapter information or feature lists.
      data.errorCode = 'feature-read';
      return null;
    }
  }
  function status() {
    if (!data.startRequested) return 'not-requested';
    if (!data.timerQuery) return 'timer-unavailable';
    if (!data.counterAvailable) return 'no-counter';
    if (data.stopCount) return 'stop-observed';
    if (data.positive) return 'positive';
    if (data.invalid) return 'invalid';
    return data.zero ? 'zero-only' : 'waiting';
  }
  return {
    request(engine, timerQuery) {
      data.startRequested = true;
      data.adapterSupported = feature(engine, 'supportedExtensions');
      data.deviceEnabled = feature(engine, 'enabledExtensions');
      data.timerQuery = !!timerQuery;
    },
    started(counter) {
      data.counterAvailable = counter != null;
    },
    stopped() {
      data.stopCount++;
    },
    // One observation per changed count, even if several GPU frames finished.
    sample(ms) {
      if (ms === undefined) return;
      data.counterAdvances++;
      if (!Number.isFinite(ms) || ms < 0) data.invalid++;
      else if (ms === 0) data.zero++;
      else data.positive++;
    },
    report() {
      return { ...data, status: status() };
    },
  };
}

// Only the session start supplies an observer. A separate 10s recording
// shares Babylon's timer and can stop it, even while Play is still sampling.
export function gpuTimer(engine) {
  let observer;
  return (value, sessionTiming) => {
    const timerQuery = engine.getCaps().timerQuery;
    if (sessionTiming) {
      observer = sessionTiming;
      observer.request(engine, timerQuery);
    }
    if (!timerQuery) return null;
    engine.captureGPUFrameTime(value);
    if (!value) observer?.stopped();
    return value ? engine.getGPUFrameTimeCounter() : null;
  };
}
