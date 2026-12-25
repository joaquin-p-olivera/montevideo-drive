import { recording, snapshot } from './diagnostics.js';
import { cadence } from './cadence.js';
import { route } from './stress.js';

// Test mode only. Keep the same 520 simulation ticks on slow and fast
// devices. A missed deadline extends the run, never skips part of the turn.
export async function driveReview(
  sim,
  settings,
  ticks = 520,
  next = () => new Promise((resolve) => requestAnimationFrame(resolve))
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
  const follow = route(sim);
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
    for (let tick = 0; tick <= ticks; tick += stride) {
      let now;
      do {
        now = await next();
        if (document.hidden || interrupted) throw Error('Interrupted measurement');
      } while (!limiter.ready(now, cap));
      const start = performance.now();
      follow(tick / 60);
      engine.draw();
      timing = run.sample(now, performance.now() - start, tick === ticks);
      if (tick % 30 === 0 || tick === ticks) {
        const state = snapshot(sim, settings);
        if (settings.volume)
          samples.push({
            tick,
            indices: state.indices,
            shadowPasses: state.shadowPasses,
            activeTiles: state.activeTiles,
            nearbyBodies: state.nearbyBodies,
            sedans: state.districtSedans,
            pending: state.sectorPending,
            errors: state.sectorErrors,
          });
        for (const key of Object.keys(peak))
          if (state[key] != null) peak[key] = Math.max(peak[key] ?? 0, state[key]);
      }
    }
    return {
      version: 1,
      route: 'rivera',
      ticks,
      initial,
      final: snapshot(sim, settings),
      sampledPeak: peak,
      ...(settings.volume ? { samples } : {}),
      ...timing,
    };
  } finally {
    run?.stop();
    document.removeEventListener('visibilitychange', stop);
    window.removeEventListener('resize', stop);
  }
}

// A fresh navigation between runs releases the previous scene and GPU
// resources. The only handoff is one tab-local report, consumed once.
const handoff = 'montevideo.rivera.comparison.v1';

export function compareRoutes(first, second) {
  const district = !!(first.initial.graphics.districtStudy || second.initial.graphics.districtStudy);
  const street = !!(first.initial.graphics.streetStudy || second.initial.graphics.streetStudy);
  const flag = street ? 'streetStudy' : district ? 'districtStudy' : 'riveraTrial';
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
        if (district && key === flag) continue;
        if (block && ['frontage', 'riveraBlock'].includes(key)) continue;
        if (key !== 'riveraTrial' && frame.graphics[key] !== reference.graphics[key])
          throw Error('Mismatched effect ' + key);
      }
    }
  }
  return {
    version: 1,
    ...(street ? { profiles: ['district', 'street'] } : district ? { profiles: ['block', 'district'] } : {}),
    first: first === baseline ? 'baseline' : 'studio',
    baseline,
    studio,
  };
}

function describe(report) {
  return report.fps.toFixed(1) + ' FPS · p95 ' + report.frameMs.p95.toFixed(1) + ' ms';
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
  const paired = ['1', 'block', 'district', 'street'].includes(url.searchParams.get('pair'));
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
    loading.style.display = 'none';
    try {
      let prior;
      if (paired) {
        if (resuming) prior = JSON.parse(sessionStorage.getItem(handoff));
        sessionStorage.removeItem(handoff);
        if (resuming && !prior) throw Error('Missing comparison baseline');
      }
      const current = await driveReview(sim, settings);
      if (paired && !resuming) {
        sessionStorage.setItem(handoff, JSON.stringify(current));
        if (street) url.searchParams.set('rivera', settings.streetStudy ? 'district' : 'street');
        else if (district) url.searchParams.set('rivera', settings.districtStudy ? 'block' : 'district');
        else if (settings.riveraTrial) url.searchParams.delete('rivera');
        else url.searchParams.set('rivera', block ? 'block' : 'studio');
        if (block) url.searchParams.delete('frontage');
        url.searchParams.set('resumePair', '1');
        status.textContent = 'Primera pasada lista. Cargando la otra versión…';
        location.replace(url);
        return;
      }
      const report = paired ? compareRoutes(prior, current) : current;
      const data = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
      download.href = URL.createObjectURL(data);
      download.download = paired ? 'rivera-comparacion.json' : 'buceo-rivera.json';
      download.hidden = false;
      const result = paired
        ? (street ? 'Barrio · ' : district ? 'Cuadra · ' : 'Base · ') +
          describe(report.baseline) +
          (street ? ' / Calle · ' : district ? ' / Barrio · ' : block ? ' / Cuadra · ' : ' / Studio · ') +
          describe(report.studio)
        : describe(current);
      status.textContent = result + ' · ' + current.final.width + ' × ' + current.final.height;
    } catch (error) {
      status.textContent = 'Medición interrumpida. Mantené la pestaña visible y sin redimensionar.';
      console.warn(error);
    } finally {
      loading.style.display = '';
      button.disabled = false;
      button.textContent = paired ? 'Repetir comparación' : 'Repetir recorrido';
    }
  }
  button.onclick = () => run(false);
  if (next) void run(true);
  else if (settings.fixedReview && !document.hidden) void run(false);
}
