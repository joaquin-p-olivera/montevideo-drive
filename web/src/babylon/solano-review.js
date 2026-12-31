// Regular Play shares the pipeline preparation, never the study's graphics
// overrides. Keep other benchmarks isolated unless explicitly measuring it.
export function preparePlay(params, settings) {
  if (
    !settings.stablePlay ||
    settings.webgl ||
    params.has('rivera') ||
    params.has('frontage') ||
    params.has('pair')
  )
    return;
  if (params.has('test') && params.get('warm') !== '1') return;
  settings.preparePipelines = params.get('warm') !== '0';
}

// Keep the experimental path out of normal Play, saved preferences and
// the existing Rivera studies. The two runs use separate WebGPU devices.
export function prepareSolano(params, settings) {
  const paired = params.get('pair') === 'solano';
  if (!params.has('test') || !(paired || params.get('solano') === '1')) return;
  if (
    settings.webgl ||
    !settings.stablePlay ||
    params.has('rivera') ||
    params.has('frontage') ||
    (!paired && params.has('pair'))
  )
    throw Error('La prueba Solano requiere Play WebGPU sin otros estudios.');
  const experiment = params.get('solano') === '1';
  Object.assign(settings, {
    solano: experiment,
    preparePipelines: params.get('warm') !== '0',
    hour: 12,
    night: false,
    wet: false,
    storm: false,
    cloudy: false,
    adaptive: false,
    spatial: true,
    temporal: !experiment,
    aa: !experiment,
    msaa: experiment,
    sharp: false,
    ao: !experiment,
    bloom: !experiment,
    ssr: false,
  });
  Object.assign(settings.session, { level: 2, cap: 30, population: {} });
  if (paired || params.get('benchmark') === '1080') settings.fixedReview = true;
}

function verify(run, experiment) {
  if (run.route !== 'rivera' || run.ticks !== 520 || run.frameMs?.count !== 260)
    throw Error('Recorrido incompleto');
  for (const frame of [run.initial, run.final]) {
    if (
      !frame.webgpu ||
      frame.cap !== 30 ||
      frame.width !== 1920 ||
      frame.height !== 1080 ||
      frame.cars !== 100 ||
      frame.people !== 200 ||
      frame.level !== 2 ||
      frame.graphics.hour !== 12 ||
      frame.graphics.solano !== experiment ||
      frame.motionAA !== !experiment ||
      frame.graphics.wet ||
      frame.graphics.cloudy ||
      frame.graphics.adaptive ||
      frame.sectorErrors !== 0 ||
      (experiment && (frame.mainSamples !== 4 || frame.postPasses !== 0))
    )
      throw Error('Perfil de Solano incompleto');
  }
}

export function compareSolano(first, second) {
  const reversed = first.initial.graphics.solano;
  const [baseline, studio] = reversed ? [second, first] : [first, second];
  verify(baseline, false);
  verify(studio, true);
  if (baseline.initial.graphics.preparePipelines !== studio.initial.graphics.preparePipelines)
    throw Error('Las pasadas tienen distinta preparación gráfica');
  return {
    version: 1,
    profiles: ['play', 'solano'],
    first: reversed ? 'studio' : 'baseline',
    baseline,
    studio,
  };
}
