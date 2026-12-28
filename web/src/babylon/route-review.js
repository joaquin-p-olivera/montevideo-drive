import { distribution, pacing, recording, snapshot } from './diagnostics.js';
import { cadence } from './cadence.js';
import { route } from './stress.js';

// Test mode only. Keep the same 520 simulation ticks on slow and fast
// devices. A missed deadline extends the run, never skips part of the turn.
export async function driveReview(
  sim,
  settings,
  ticks = 520,
  next = () => new Promise((resolve) => requestAnimationFrame(resolve)),
  progress = () => {}
) {
  const { engine } = sim;
  const { cap, level } = settings.session;
  const stride = cap === 60 ? 1 : 2;
  if (![30, 60].includes(cap) || !Number.isInteger(ticks) || ticks < stride || ticks > 520 || ticks % stride)
    throw Error('Invalid route length or cadence');
  let interrupted = false;
  const stop = () => {
    interrupted = true;
  };
  const limiter = cadence();
  let follow = route(sim);
  const endurance = settings.fixedReview && settings.endurance;
  const cancel = (event) => {
    if (event.key === 'Escape') stop();
  };
  if (endurance) window.addEventListener('keydown', cancel);
  document.addEventListener('visibilitychange', stop);
  window.addEventListener('resize', stop);
  let run;
  try {
    sim.reset(level);
    follow(0);
    await sim.ready();
    await engine.present();
    const initial = snapshot(sim, settings);
    if (
      settings.fixedReview &&
      (initial.width !== 1920 ||
        initial.height !== 1080 ||
        cap !== 30 ||
        initial.cars !== 100 ||
        initial.people !== 200)
    )
      throw Error('Unexpected Full HD workload');
    const samples = [];
    const peak = { residentSectorBytes: initial.residentSectorBytes, jsHeapBytes: initial.jsHeapBytes };
    if (settings.districtStudy) {
      if (!initial.districtReady) throw Error('Incomplete district assets');
      for (const key of ['districtWalkers', 'districtSedans', 'districtVans']) peak[key] = initial[key];
    }
    run = recording(engine, cap, Infinity);
    let timing;
    const minutes = [];
    let intervals = [],
      lap = 0,
      first,
      previous,
      second = -1;
    for (let tick = 0; ; tick += stride) {
      let now;
      do {
        now = await next();
        if (document.hidden || interrupted) throw Error('Interrupted measurement');
      } while (!limiter.ready(now, cap));
      const start = performance.now();
      first ??= now;
      const elapsed = now - first;
      // Include lap resets, upload stalls and late frames in the same RAF
      // timeline. Never wait for sector readiness between laps.
      if (tick > ticks) {
        sim.reset(level);
        follow = route(sim);
        tick = stride;
        lap++;
      }
      follow(tick / 60);
      const simulationMs = performance.now() - start;
      engine.draw();
      const done = endurance ? elapsed >= 900000 : tick === ticks;
      timing = run.sample(now, performance.now() - start, done, simulationMs);
      if (endurance) {
        if (previous !== undefined) intervals.push(now - previous);
        previous = now;
        if (second !== Math.floor(elapsed / 1000)) {
          second = Math.floor(elapsed / 1000);
          progress(second);
        }
        if (elapsed >= (minutes.length + 1) * 60000 && intervals.length) {
          const duration = intervals.reduce((sum, value) => sum + value, 0);
          minutes.push({
            elapsedMs: elapsed,
            fps: (1000 * intervals.length) / duration,
            pacing: pacing(intervals, cap),
            frameMs: distribution(intervals),
          });
          intervals = [];
        }
      }
      if (tick % 30 === 0 || tick === ticks || done) {
        const state = snapshot(sim, settings);
        if (settings.volume)
          samples.push({
            tick,
            ...(endurance
              ? {
                  lap,
                  elapsedMs: elapsed,
                  residentBytes: state.residentSectorBytes,
                  jsHeapBytes: state.jsHeapBytes,
                }
              : {}),
            indices: state.indices,
            shadowPasses: state.shadowPasses,
            activeTiles: state.activeTiles,
            ...(settings.integratedBlock ? { fitted: state.fitted, textures: state.textures } : {}),
            nearbyBodies: state.nearbyBodies,
            sedans: state.districtSedans,
            pending: state.sectorPending,
            errors: state.sectorErrors,
          });
        for (const key of Object.keys(peak))
          if (state[key] != null) peak[key] = Math.max(peak[key] ?? 0, state[key]);
      }
      if (done) break;
    }
    const final = snapshot(sim, settings);
    return {
      ...(endurance
        ? {
            minutes,
            lapsStarted: lap + 1,
            meetsTarget:
              initial.webgpu === true &&
              final.webgpu === true &&
              initial.rigsLoaded !== false &&
              initial.modelsLoaded !== false &&
              (!settings.integratedBlock ||
                (initial.fitted?.sites > 0 &&
                  (!settings.interior || initial.room === settings.interior) &&
                  samples.every((s) => s.fitted?.sites === initial.fitted.sites))) &&
              initial.sunMaps === 2 &&
              final.width === 1920 &&
              final.height === 1080 &&
              final.sectorPending === 0 &&
              samples.every((s) => s.errors === 0) &&
              minutes.length === 15 &&
              minutes.every((m) => m.fps >= 29.5 && m.frameMs.p95 <= 35) &&
              timing.fps >= 29.5 &&
              timing.frameMs.p95 <= 35,
          }
        : {}),
      version: 1,
      route: 'rivera',
      ticks,
      initial,
      final,
      sampledPeak: peak,
      ...(settings.volume ? { samples } : {}),
      ...timing,
    };
  } finally {
    if (endurance) window.removeEventListener('keydown', cancel);
    run?.stop();
    document.removeEventListener('visibilitychange', stop);
    window.removeEventListener('resize', stop);
  }
}

// A fresh navigation between runs releases the previous scene and GPU
// resources. The only handoff is one tab-local report, consumed once.
const handoff = 'montevideo.rivera.comparison.v1';

export function compareRoutes(first, second, mode = false) {
  const temporal = mode === true;
  const edges = mode === 'edges';
  const district = !!(first.initial.graphics.districtStudy || second.initial.graphics.districtStudy);
  const street = !!(first.initial.graphics.streetStudy || second.initial.graphics.streetStudy);
  const flag = edges
    ? 'edgeStudy'
    : temporal
      ? 'temporal'
      : street
        ? 'streetStudy'
        : district
          ? 'districtStudy'
          : 'riveraTrial';
  if (first.initial.graphics[flag] === second.initial.graphics[flag])
    throw Error('Expected both visual profiles');
  const [baseline, studio] = first.initial.graphics[flag] ? [second, first] : [first, second];
  const reference = baseline.initial;
  const block = !!studio.initial.graphics.riveraBlock;
  for (const run of [baseline, studio]) {
    if (run.ticks !== 520 || run.route !== 'rivera') throw Error('Incomplete Rivera route');
    for (const frame of [run.initial, run.final]) {
      if (
        frame.graphics[flag] !== (run === studio) ||
        (street && !frame.graphics.districtStudy) ||
        (district && !(frame.graphics.riveraTrial && frame.graphics.riveraBlock && frame.graphics.frontage))
      )
        throw Error('Expected both visual profiles');
      if (temporal && (!frame.webgpu || frame.motionAA !== (run === studio)))
        throw Error('Temporal AA unavailable');
      if (
        edges &&
        (!frame.webgpu ||
          !frame.motionAA ||
          !frame.graphics.temporal ||
          frame.graphics.cubic !== (run === studio))
      )
        throw Error('Edge comparison unavailable');
      if (district && (street || run === studio) && !frame.districtReady)
        throw Error('Incomplete district assets');
      for (const key of ['cap', 'width', 'height', 'level', 'webgpu', 'cars', 'people']) {
        if (frame[key] !== reference[key]) throw Error('Mismatched route parameter ' + key);
      }
      if (
        block &&
        !district &&
        (frame.graphics.riveraBlock !== (run === studio) || frame.graphics.frontage !== (run === studio))
      )
        throw Error('Incomplete block profile');
      for (const key of Object.keys(reference.graphics)) {
        if (edges && (key === flag || key === 'cubic' || typeof reference.graphics[key] === 'function'))
          continue;
        if (temporal && (key === flag || typeof reference.graphics[key] === 'function')) continue;
        if (district && key === flag) continue;
        if (block && ['frontage', 'riveraBlock'].includes(key)) continue;
        if (key !== 'riveraTrial' && frame.graphics[key] !== reference.graphics[key])
          throw Error('Mismatched effect ' + key);
      }
    }
  }
  return {
    version: 1,
    ...(edges
      ? { profiles: ['normal', 'integral'] }
      : temporal
        ? { profiles: ['base', 'temporal'] }
        : street
          ? { profiles: ['district', 'street'] }
          : district
            ? { profiles: ['block', 'district'] }
            : {}),
    first: first === baseline ? 'baseline' : 'studio',
    baseline,
    studio,
  };
}

function describe(report, stalls = false) {
  const summary = report.fps.toFixed(1) + ' FPS · p95 ' + report.frameMs.p95.toFixed(1) + ' ms';
  return stalls ? summary + ' · cuadros >50 ms ' + report.pacing.over50 : summary;
}

export function reviewButton(sim, settings) {
  const button = document.getElementById('start');
  const status = document.getElementById('status');
  const loading = document.getElementById('loading');
  const download = document.getElementById('download');
  const url = new URL(location.href);
  const block = settings.riveraBlock || url.searchParams.get('pair') === 'block';
  const street = settings.streetStudy || url.searchParams.get('pair') === 'street';
  const district = settings.districtStudy || url.searchParams.get('pair') === 'district';
  const temporal = settings.stablePlay && url.searchParams.get('pair') === 'temporal';
  const edges = url.searchParams.get('pair') === 'edges';
  if (
    edges &&
    (!settings.stablePlay || settings.webgl || !sim.engine.motionAA || settings.cubic !== settings.edgeStudy)
  ) {
    button.disabled = true;
    status.textContent = 'La comparación de bordes requiere Play con WebGPU y TAA activos.';
    return;
  }
  if (temporal && (settings.webgl || !!sim.engine.motionAA !== settings.temporal)) {
    button.disabled = true;
    status.textContent = 'La comparación temporal requiere WebGPU y soporte de TAA.';
    return;
  }
  const paired =
    edges || temporal || ['1', 'block', 'district', 'street'].includes(url.searchParams.get('pair'));
  if (block && paired) url.searchParams.set('pair', street ? 'street' : district ? 'district' : 'block');
  const next = paired && url.searchParams.has('resumePair');
  url.searchParams.delete('resumePair');
  if (next) history.replaceState(null, '', url);
  button.textContent = paired ? 'Comparar las dos versiones' : 'Medir recorrido';
  status.textContent = 'Rivera · Recorrido automático · Mantené esta pestaña visible';
  button.after(download);
  if (paired) {
    download.style.color = '#99eedc';
    download.style.marginLeft = '1rem';
    status.textContent =
      'Rivera · Dos pasadas automáticas con una recarga. Mantené la pestaña visible y sin redimensionar.';
  }
  async function run(resuming) {
    if (download.href) URL.revokeObjectURL(download.href);
    download.hidden = true;
    button.disabled = true;
    const timer = settings.endurance && document.createElement('div');
    if (timer) {
      timer.id = 'rivera-timer';
      document.body.append(timer);
    }
    loading.style.display = 'none';
    try {
      let prior;
      if (paired) {
        if (resuming) prior = JSON.parse(sessionStorage.getItem(handoff));
        sessionStorage.removeItem(handoff);
        if (resuming && !prior) throw Error('Missing comparison baseline');
      }
      const current = await driveReview(sim, settings, 520, undefined, (seconds) => {
        const elapsed = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') + ' / 15:00';
        timer.textContent = 'Rivera · ' + elapsed + ' · Esc para cancelar';
      });
      if (paired && !resuming) {
        sessionStorage.setItem(handoff, JSON.stringify(current));
        if (edges) url.searchParams.set('edges', settings.edgeStudy ? 'normal' : 'integral');
        else if (temporal) url.searchParams.set('temporal', settings.temporal ? '0' : '1');
        else if (street) url.searchParams.set('rivera', settings.streetStudy ? 'district' : 'street');
        else if (district) url.searchParams.set('rivera', settings.districtStudy ? 'block' : 'district');
        else if (settings.riveraTrial) url.searchParams.delete('rivera');
        else url.searchParams.set('rivera', block ? 'block' : 'studio');
        if (block) url.searchParams.delete('frontage');
        url.searchParams.set('resumePair', '1');
        status.textContent = 'Primera pasada lista. Cargando la otra versión…';
        location.replace(url);
        return;
      }
      const report = paired ? compareRoutes(prior, current, edges ? 'edges' : temporal) : current;
      const data = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
      download.href = URL.createObjectURL(data);
      download.download = paired ? 'rivera-comparacion.json' : 'buceo-rivera.json';
      if (settings.endurance) download.download = 'rivera-15min.json';
      download.hidden = false;
      const result = paired
        ? (street ? 'Barrio · ' : district ? 'Cuadra · ' : 'Base · ') +
          describe(report.baseline, temporal || edges) +
          (edges
            ? ' / Bordes · '
            : temporal
              ? ' / TAA · '
              : street
                ? ' / Calle · '
                : district
                  ? ' / Barrio · '
                  : block
                    ? ' / Cuadra · '
                    : ' / Studio · ') +
          describe(report.studio, temporal || edges)
        : describe(current);
      const verdict = settings.endurance
        ? current.meetsTarget
          ? 'Objetivo cumplido · '
          : 'Revisar resultados · '
        : '';
      status.textContent = verdict + result + ' · ' + current.final.width + ' × ' + current.final.height;
    } catch (error) {
      status.textContent = 'Medición interrumpida. Mantené la pestaña visible y sin redimensionar.';
      console.warn(error);
    } finally {
      if (timer) timer.remove();
      loading.style.display = '';
      button.disabled = false;
      button.textContent = paired ? 'Repetir comparación' : 'Repetir recorrido';
    }
  }
  button.onclick = () => run(false);
  if (next) void run(true);
  else if (settings.fixedReview && !document.hidden) void run(false);
}
