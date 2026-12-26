// The v1 Rivera exporter advances two simulation ticks per drawn frame,
// including across resets. Wall-clock minutes end on the first delivered
// frame past the boundary. Keep those actual durations when checking FPS.
function requireField(condition, message) {
  if (!condition) throw new Error(message);
}

const count = (value) => Number.isSafeInteger(value) && value >= 0;
const size = (value) => Number.isFinite(value) && value >= 0;
const onTarget = (period) => period.fps >= 29.5 && period.frameMs.p95 <= 35;

function checkPeriod(period, duration, label) {
  const frame = period?.frameMs;
  const gaps = period?.pacing;
  requireField(
    size(duration) &&
      duration > 0 &&
      count(frame?.count) &&
      frame.count > 0 &&
      [frame.p50, frame.p95, frame.p99, frame.max].every(size) &&
      frame.p50 <= frame.p95 &&
      frame.p95 <= frame.p99 &&
      frame.p99 <= frame.max &&
      count(gaps?.over50) &&
      count(gaps.over100) &&
      gaps.over100 <= gaps.over50 &&
      gaps.over50 <= frame.count &&
      size(period.fps) &&
      Math.abs(period.fps - (1000 * frame.count) / duration) < 1e-5,
    'Tiempos o cantidad de cuadros inconsistentes en ' + label + '.'
  );
}

function matchGraphics(a, b) {
  const profilesDiffer = a.showcase !== b.showcase;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (profilesDiffer && ['showcase', 'architecture', 'temporal'].includes(key)) continue;
    // The film profile in game.js is a map of toggles. JSON parsing makes
    // independent objects for the initial and final snapshots.
    if (key === 'film' && a.film && b.film) {
      for (const effect of new Set([...Object.keys(a.film), ...Object.keys(b.film)])) {
        requireField(a.film[effect] === b.film[effect], 'Cambió el efecto de película ' + effect + '.');
      }
      continue;
    }
    requireField(a[key] === b[key], 'Cambió la configuración gráfica de ' + key + '.');
  }
}

function checkSnapshot(state) {
  const g = state?.graphics;
  requireField(
    state?.webgpu === true &&
      state.width === 1920 &&
      state.height === 1080 &&
      state.cap === 30 &&
      state.level === 2 &&
      state.cars === 100 &&
      state.people === 200 &&
      state.mode === 'drive' &&
      state.sunMaps === 2 &&
      g?.webgl === false &&
      g.adaptive === false,
    'Usá WebGPU, Ultra a 1080p, 30 FPS, dos mapas de sombras, 100 autos y 200 peatones.'
  );
  requireField(
    g.fixedReview === true &&
      g.endurance === true &&
      g.volume === true &&
      typeof g.showcase === 'boolean' &&
      typeof g.architecture === 'boolean' &&
      typeof g.temporal === 'boolean' &&
      (g.showcase || (!g.temporal && !g.architecture)) &&
      g.vehicle === 'gt' &&
      g.hour === 16 &&
      g.cloudy === false &&
      g.wet === false &&
      g.storm === false,
    'Usá el recorrido de 15 minutos con GT, a las 16 h y cielo despejado.'
  );
  requireField(
    count(state.sectorPending) &&
      count(state.sectorErrors) &&
      (!g.showcase || (typeof state.rigsLoaded === 'boolean' && typeof state.modelsLoaded === 'boolean')),
    'Faltan indicadores de carga.'
  );
}

function checkSamples(run) {
  const { samples, frameMs, ticks } = run;
  requireField(Array.isArray(samples) && samples.length > 0, 'Faltan muestras de sectores.');
  let last = -1,
    step = 0,
    lap = 0;
  for (const sample of samples) {
    const tick = Math.min(step, ticks, frameMs.count * 2 - lap * ticks);
    requireField(
      (tick !== 0 || last === -1) &&
        (lap * ticks + tick !== frameMs.count * 2 || sample?.elapsedMs === run.elapsedMs) &&
        sample?.tick === tick &&
        sample.lap === lap &&
        size(sample.elapsedMs) &&
        sample.elapsedMs > last &&
        sample.elapsedMs <= run.elapsedMs &&
        count(sample.errors) &&
        count(sample.pending) &&
        size(sample.residentBytes) &&
        (sample.jsHeapBytes === null || size(sample.jsHeapBytes)),
      'Hay muestras de sectores incompletas o fuera de orden.'
    );
    last = sample.elapsedMs;
    if (tick === ticks) {
      lap++;
      step = 30;
    } else step += 30;
  }
  const end = samples.at(-1);
  requireField(
    samples[0].elapsedMs === 0 &&
      last === run.elapsedMs &&
      end.lap + 1 === run.lapsStarted &&
      end.lap * ticks + end.tick === frameMs.count * 2,
    'El registro de sectores no cubre todo el recorrido.'
  );
}

export function validateRun(run) {
  requireField(
    run?.version === 1 &&
      run.route === 'rivera' &&
      run.ticks === 520 &&
      Array.isArray(run.minutes) &&
      run.minutes.length === 15 &&
      size(run.elapsedMs) &&
      run.elapsedMs >= 900000,
    'Elegí un informe completo de Rivera de 15 minutos.'
  );
  checkSnapshot(run.initial);
  checkSnapshot(run.final);
  requireField(
    run.initial.graphics.showcase === run.final.graphics.showcase,
    'El perfil cambió en la pasada.'
  );
  matchGraphics(run.initial.graphics, run.final.graphics);
  checkPeriod(run, run.elapsedMs, 'el total');
  let previous = 0,
    frames = 0;
  for (const [i, minute] of run.minutes.entries()) {
    const boundary = (i + 1) * 60000;
    requireField(size(minute?.elapsedMs) && minute.elapsedMs >= boundary, 'Minuto incompleto.');
    checkPeriod(minute, minute.elapsedMs - previous, 'el minuto ' + (i + 1));
    requireField(minute.elapsedMs - boundary <= minute.frameMs.max + 1e-5, 'Duración de minuto inválida.');
    previous = minute.elapsedMs;
    frames += minute.frameMs.count;
  }
  requireField(
    previous === run.elapsedMs && frames === run.frameMs.count,
    'El total difiere de los minutos.'
  );
  checkSamples(run);
  const passed =
    run.initial.rigsLoaded !== false &&
    run.initial.modelsLoaded !== false &&
    run.final.sectorPending === 0 &&
    run.samples.every((s) => s.errors === 0) &&
    run.minutes.every(onTarget) &&
    onTarget(run);
  requireField(run.meetsTarget === passed, 'El resultado declarado difiere de las mediciones.');
  return run;
}

export function profile(run) {
  const g = run.initial.graphics;
  return g.showcase
    ? 'Showcase' +
        (g.compactScans ? ' 2K' : '') +
        (g.architecture ? '' : ' sin arquitectura') +
        (g.temporal ? ' con temporal' : ' sin temporal')
    : 'Volume';
}

const signed = new Intl.NumberFormat('es-UY', {
  signDisplay: 'exceptZero',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function compareRuns(first, second) {
  for (const run of [first, second]) {
    validateRun(run);
    requireField(
      [run.initial, run.final].every(
        (s) => s.modelsLoaded !== false && s.rigsLoaded !== false && s.sectorErrors === 0
      ) &&
        run.final.sectorPending === 0 &&
        run.samples.every((s) => s.errors === 0),
      'No se pueden comparar pasadas con recursos incompletos o errores de carga.'
    );
  }
  const a = first.initial.graphics,
    b = second.initial.graphics;
  // For a texture-only test, require both explicit settings and identical
  // Showcase profiles. Never mask scan changes inside one run.
  if (
    a.showcase &&
    b.showcase &&
    typeof a.compactScans === 'boolean' &&
    typeof b.compactScans === 'boolean'
  ) {
    matchGraphics({ ...a, compactScans: b.compactScans }, b);
  } else matchGraphics(a, b);
  return (
    profile(first) +
    ' → ' +
    profile(second) +
    ' · Segunda menos primera · ' +
    signed.format(second.fps - first.fps) +
    ' FPS · p95 ' +
    signed.format(second.frameMs.p95 - first.frameMs.p95) +
    ' ms'
  );
}
