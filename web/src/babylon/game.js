import { prepareTraffic } from '../traffic-kernel.mjs';
import { freePlayWatch, observedView } from './solano-watch.js';
import { preparePlay, prepareSolano } from './solano-review.js';
import { weatherReview } from './weather-transition.js';
import { frameCheck, firstView } from './frame-check.js';
import { recoveryURL } from '../../public/launch.mjs';
import { honk, reactionFrame, resetReactions } from './pedestrian-reactions.mjs';
import { rooms } from '../rivera-lab/block-assets.js';
import { route, routeKeys } from './stress.js';
import { detailedPlay, filmProfile } from './film.js';
import { driveReview, reviewButton } from './route-review.js';
import { recording, snapshot } from './diagnostics.js';
import { buceo } from './pilot.js';
import { startupTrace } from './startup-trace.js';
import { gpuTimingStatus } from './gpu-timing-status.js';
import { rafTrace } from './raf-trace.js';
import { adaptiveScale, cadence } from './cadence.js';
import { driveSize } from './preferences.js';
import { profiles } from './profiles.js';
import { vehicles } from './vehicles.js';
import { gameSession, temporalPlay, weatherFlags } from './session.js';
import { drivingAudio } from '../driving-audio.mjs';

const el = (id) => document.getElementById(id);
const effects = {
  ao: 'Oclusión',
  bounce: 'Rebote solar',
  aa: 'FXAA',
  msaa: 'MSAA 4×',
  sharp: 'Nitidez',
  adaptive: 'Resolución dinámica',
  bloom: 'Bloom',
  shadows: 'Sombras',
  graded: 'Color',
  planar: 'Reflejo planar',
  ssr: 'Reflejos SSR',
};
const time = (h) => [Math.floor(h), Math.round(h * 60) % 60].map((v) => String(v).padStart(2, '0')).join(':');

export async function startGame(webgl = false, loadCivilian = null, urban = null) {
  const params = new URLSearchParams(location.search);
  const test = params.has('test');
  const { settings, session } = gameSession(params);
  const pacing = !test && params.get('pacing') === '1';
  const tracePlay = pacing || (!test && params.get('diagnostico') === '1');
  settings.tracePlay = tracePlay;
  const timing = tracePlay && params.get('gpuTiming') === '1' ? gpuTimingStatus() : null;
  const detail = params.get('detalle') === '1';
  settings.detailMotion = params.get('movimiento') === '1';
  settings.crisp = settings.detailMotion && params.get('nitidez') !== '0';
  settings.reconstruct = settings.detailMotion && params.get('reconstruccion') !== '0';
  settings.display = settings.reconstruct && params.get('pantalla') !== '0';
  settings.coverage = settings.reconstruct && params.get('cobertura') === '4';
  settings.stableCoverage = settings.coverage && settings.crisp && params.get('estabilidad') !== '0';
  settings.displayEdges =
    settings.stableCoverage &&
    settings.display &&
    window.devicePixelRatio > 1 &&
    params.get('retina') !== '0';
  settings.webgl = webgl;
  settings.stablePlay = !params.has('rivera') && params.get('stability') !== '0';
  settings.spatial = settings.stablePlay && params.get('spatial') !== '0';
  settings.fixedExposure = test && params.get('exposure') === 'fixed';
  settings.film = filmProfile(params);
  settings.showcase = params.get('rivera') === 'showcase';
  settings.architecture = settings.showcase && params.get('architecture') !== '0';
  // Keep the integrated Solano kit available on the compatibility path as well.
  const solanoKits = settings.stablePlay || (settings.architecture && !!loadCivilian);
  const tenant = settings.stablePlay ? 'coffee' : params.get('storefront');
  if (solanoKits && tenant !== 'off') settings.storefront = tenant === 'books' ? 'books' : 'coffee';
  settings.integratedBlock = solanoKits && (settings.stablePlay || params.get('block') !== '0');
  const room = settings.stablePlay ? 'cafe' : params.get('interior');
  if (settings.integratedBlock && settings.storefront === 'coffee')
    settings.interior = rooms.includes(room) ? room : 'cafe';
  settings.temporal = temporalPlay(params, settings);
  preparePlay(params, settings);
  prepareSolano(params, settings);
  const manual =
    settings.solano && params.get('manual') === '1' && !params.has('route') && !params.has('pair');
  settings.compactScans = params.get('scans') === '2k';
  settings.volume = settings.showcase || params.get('rivera') === 'volume';
  if (settings.volume) settings.singleBounce = params.get('indirect') === 'single';
  if (settings.volume) {
    settings.singleShadow = params.get('shadow') === 'single';
    settings.fixedPenumbra = params.get('shadow') === 'pcf';
    settings.fullCasters = params.get('casters') === 'all';
    settings.baseRange = params.get('range') === 'base';
  }
  if (
    test &&
    settings.volume &&
    params.get('route') === 'rivera' &&
    params.get('benchmark') === '1080' &&
    !params.has('pair')
  ) {
    settings.fixedReview = true;
    settings.endurance = params.get('minutes') === '15';
    settings.adaptive = false;
    session.cap = 30;
    session.level = 2;
    session.height = 1080;
    session.population = {};
  }
  settings.urban = urban;
  settings.detailedPlay = detailedPlay(params, settings);
  settings.directResolve =
    settings.detailedPlay && settings.temporal && settings.coverage && params.get('resolve') !== 'legacy';
  settings.loadCivilian = loadCivilian;
  settings.streetStudy = !!settings.film || params.get('rivera') === 'street';
  settings.districtStudy =
    settings.streetStudy || params.get('rivera') === 'district' || (test && params.get('pair') === 'street');
  settings.riveraBlock =
    settings.districtStudy || params.get('rivera') === 'block' || (test && params.get('pair') === 'district');
  settings.frontage = settings.riveraBlock || params.get('frontage') === '1';
  settings.riveraTrial = settings.riveraBlock || params.get('rivera') === 'studio';
  const { save } = session;
  const world = el('world'),
    menu = el('options');
  // Sample the clock only when spawning. Changing the sun must not teleport traffic.
  if (!test) session.population.hour = settings.hour;
  const begin = performance.now();
  await prepareTraffic();
  const trafficReadyMs = performance.now() - begin;
  const timeline = tracePlay ? startupTrace(params, webgl) : undefined;
  timeline?.mark('setupStart', begin);
  timeline?.mark('trafficEnd', begin + trafficReadyMs);
  let sim;
  try {
    sim = await buceo(world, settings, timeline);
  } finally {
    timeline?.closeResources();
  }
  const setupMs = performance.now() - begin;
  timeline?.mark('setupEnd', begin + setupMs);
  let readyMs;
  const { drive, explore, engine, nav } = sim;
  const backend = webgl ? 'WebGL 2' : 'WebGPU';
  const compatible = params.get('stability') === '0' && params.get('temporal') === '0';
  el('backend').textContent = compatible ? backend + ' compatible' : backend;
  const startup = new AbortController();
  let retrying = false,
    firstViewError;
  let deviceClock, gpuReads;
  const watch = manual || tracePlay ? freePlayWatch() : null;
  let stage,
    stopped = false;
  function failure(reason, phase) {
    if (stopped) return;
    console.error('Solano', phase, reason);
    stopped = true;
    watch.fail(phase, reason);
    keys.clear();
    cancelRecording();
    sound?.pause(true);
    el('speed').lastElementChild.textContent = 'Detenido';
    el('heading').textContent = 'Se interrumpió la prueba';
    el('measurement').textContent = phase + ' · ' + watch.report().failure.message;
    el('resume').textContent = 'Reiniciar prueba';
    el('resume').onclick = () => location.reload();
    for (const button of menu.querySelectorAll('button,select,input'))
      if (button !== el('resume')) button.disabled = true;
    menu.oncancel = (event) => event.preventDefault();
    if (!menu.open) menu.showModal();
    showReport();
  }
  const solanoTest = settings.solano !== undefined;
  function recover(reason, lost = false) {
    if (manual && playing) {
      failure(reason, 'WebGPU');
      return false;
    }
    if (solanoTest) {
      // A compatibility reload would invalidate the comparison and hide
      // a blank first frame or lost device from the launch screen.
      firstViewError = reason instanceof Error ? reason : Error(reason);
      return false;
    }
    const url = recoveryURL(location.href, webgl, lost);
    if (!url || retrying) return false;
    retrying = true;
    startup.abort(reason);
    console.warn(reason, 'Reiniciando en modo compatible.');
    if (!playing) el('status').textContent = 'Reintentando en modo compatible…';
    location.replace(url);
    return true;
  }
  const monitor = webgl ? null : frameCheck(world, recover);
  const keys = new Set(),
    trace = pacing ? rafTrace(cadence(), drive.car) : null,
    limiter = trace ?? cadence();
  const sound = (session.sound = drivingAudio(drive.car, drive.input, sim.traffic));
  const reviewWeather = test && params.get('route') === 'weather' ? weatherReview() : null;
  let playing = false,
    queued = false,
    last,
    mark,
    frames = 0,
    elapsed = 0;
  let run, initial;
  const download = el('download');
  const reportLink = watch ? document.createElement('a') : null;
  if (reportLink) {
    reportLink.textContent = 'Descargar diagnóstico libre';
    reportLink.download = 'solano-libre.json';
    if (tracePlay) {
      reportLink.textContent = 'Descargar sesión completa (JSON)';
      reportLink.download = 'montevideo-drive-play.json';
      const row = document.createElement('p');
      row.append(reportLink);
      el('heading').after(row);
    } else download.after(reportLink);
  }
  function showReport() {
    if (!reportLink) return;
    if (reportLink.href) URL.revokeObjectURL(reportLink.href);
    const report = watch.report();
    if (tracePlay) {
      report.play = {
        profile: 'Play',
        setupMs,
        readyMs,
        backend,
        cap: session.cap,
        warm: !!settings.preparePipelines,
        width: world.width,
        height: world.height,
        build: 'ge-v7.7',
        directResolve: !!settings.directResolve,
        trafficSim: document.documentElement.dataset.trafficSim,
        trafficReadyMs,
        trafficSteps: sim.traffic.kernel.steps,
        displayEdges: !!engine.displaySize() && settings.displayEdges,
        stableCoverage: settings.stableCoverage && engine.motionAA,
        presentation: engine.displaySize(),
        reconstruct: !!settings.reconstruct && engine.motionAA,
        crisp: !!settings.crisp && engine.motionAA,
        detailMotion: !!settings.detailMotion && engine.motionAA,
        cssWidth: world.clientWidth,
        cssHeight: world.clientHeight,
        pixelRatio: window.devicePixelRatio || 1,
        detail,
        temporal: engine.motionAA,
        adaptive: !!settings.adaptive,
      };
      if (timeline) report.play.startup = timeline.report();
      if (timing) report.play.gpuTiming = timing.report();
      if (trace) report.play.pacing = trace.report();
      if (!stopped) {
        const { network, preparation, prePassSamples } = sim.stats();
        Object.assign(report.play, { network, preparation, prePassSamples });
      }
    }
    const data = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    reportLink.href = URL.createObjectURL(data);
  }
  function cancelRecording() {
    if (!run) return;
    run.stop();
    run = null;
    el('measurement').textContent =
      'Medición interrumpida. Volvé a iniciarla para obtener 10 segundos seguidos.';
    el('menu').textContent = 'Menú · Esc';
  }
  el('recordPerformance').onclick = () => {
    if (download.href) URL.revokeObjectURL(download.href);
    download.hidden = true;
    initial = snapshot(sim, settings);
    run = recording(engine, session.cap);
    el('menu').textContent = 'Midiendo…';
    menu.close();
  };
  function measure(now, submitMs, simulationMs) {
    const result = run.sample(now, submitMs, false, simulationMs);
    if (!result) return;
    run.stop();
    run = null;
    const report = { version: 1, initial, final: snapshot(sim, settings), ...result };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    download.href = URL.createObjectURL(blob);
    download.hidden = false;
    el('measurement').textContent =
      Math.round(result.fps) + ' FPS · p95 ' + result.frameMs.p95.toFixed(1) + ' ms por cuadro';
    el('menu').textContent = 'JSON listo · Esc';
  }
  const paused = () => stopped || !playing || document.hidden || menu.open || nav.open;
  function checkpoint() {
    if (!playing) return;
    if (manual) {
      el('saveState').textContent = 'Prueba de Solano · Sin guardado';
      return;
    }
    session.remember();
    el('saveState').textContent = nav.checkpoint()
      ? 'Partida guardada en este navegador.'
      : 'No se pudo guardar la partida.';
  }
  const scale = adaptiveScale();
  function resize() {
    if (startup.signal.aborted) return;
    if (settings.fixedReview) return engine.resolution(true, 1920, 1080);
    engine.resolution(
      true,
      ...driveSize(
        world.clientWidth,
        world.clientHeight,
        session.height,
        detail ? window.devicePixelRatio || 1 : 1
      ).map((n) => Math.max(1, Math.round(n * scale.ratio)))
    );
  }
  let inspection = 0;
  function inspect(mode) {
    return sim.castCameras[Math.floor((mode - 1) / 2)]?.(mode % 2 ? 1 : 2);
  }
  let observed;
  function present() {
    if (startup.signal.aborted) return;
    const camera = inspection && inspect(inspection);
    if (!camera) inspection = 0;
    const seat = sim.control.view();
    const pose = seat || camera || explore.pose();
    if (watch)
      observed = observedView(
        explore.state(),
        settings.vehicle,
        seat && sim.control.current(),
        pose.eye,
        inspection,
        sim.control.angle()
      );
    engine.setPose(pose);
    engine.draw();
    monitor?.afterDraw();
  }
  function schedule() {
    if (!paused() && !queued && (!test || manual || (reviewWeather && !reviewWeather.done))) {
      queued = true;
      requestAnimationFrame(watch ? monitoredDraw : draw);
    }
  }
  function monitoredDraw(now) {
    stage = 'Inicio de cuadro';
    try {
      draw(now);
    } catch (error) {
      failure(error, stage);
    }
  }
  function sync() {
    watch?.reset();
    // dialog.close() clears open before the queued close event. Discard
    // pre-pause input on entry, never a fresh keydown during that gap.
    if (paused()) {
      resetReactions(sim.traffic);
      keys.clear();
      cancelRecording();
    }
    limiter.reset();
    last = mark = undefined;
    frames = 0;
    sound?.pause(paused());
    schedule();
  }
  session.pause = (on) => {
    if (on) resetReactions(sim.traffic);
    keys.clear();
    if (on) cancelRecording();
    sound?.pause(on || !playing || menu.open);
    if (!on) requestAnimationFrame(sync);
  };
  const lamps = el('lamps');
  function dashboard() {
    const { mode, flashing, signal } = sim.control.current()?.doors.lighting ?? drive.lights;
    const label =
      (flashing === 1 || flashing === 2 ? '◀︎ ' : '') +
      (signal === 2 ? 'Balizas · ' : '') +
      'Luz ' +
      mode +
      (flashing === -1 || flashing === 2 ? ' ▶︎' : '');
    if (lamps.textContent !== label) lamps.textContent = label;
    lamps.classList.toggle('flash', !!flashing);
  }
  function hud() {
    const p = explore.state();
    const bus = sim.control.current();
    if (bus) {
      drive.car.audible = false;
      lamps.hidden = !bus.doors.lighting;
      dashboard();
      el('camera').textContent = 'Vista · C';
      el('speed').firstElementChild.textContent =
        (bus.model === 'electric'
          ? 'BYD 711 ' + (bus.v < 0 ? 'R' : 'D') + ' · ' + Math.round(bus.transmission.power) + ' kW'
          : 'Torino ' +
            (bus.v < 0 ? 'R' : 'D' + (bus.transmission.gear + 1)) +
            ' · ' +
            Math.round(bus.transmission.rpm) +
            ' rpm') +
        ' · ' +
        Math.round(3.6 * Math.abs(bus.v)) +
        ' km/h';
      el('hint').textContent = sim.control.hint();
      return;
    }
    // The CPU car is the audio source. Babylon renders the parked body separately.
    drive.car.audible = p.mode === 'drive';
    lamps.hidden = !drive.car.audible;
    dashboard();
    el('speed').firstElementChild.textContent =
      p.mode === 'walk'
        ? 'A pie'
        : p.mode === 'drone'
          ? 'Dron'
          : Math.round(Math.abs(p.speed) * 3.6) + ' km/h';
    el('camera').textContent = p.mode === 'drone' ? 'Volver · C' : 'Dron · C';
    const review = sim.castCameras.length > 0 && p.mode === 'walk' && !nav.active;
    el('hint').textContent =
      (inspection && (inspection % 2 ? 'J · Primer plano' : 'J · Siguiente vista')) ||
      p.message ||
      (review && sim.castCameras.some((camera) => camera(1)) && 'J · Ver peatón   ·   F · Subir al auto') ||
      (p.edge
        ? 'Límite de Buceo'
        : nav.active
          ? 'K · Cancelar viaje'
          : p.mode === 'drone'
            ? 'Q / E · Altura   ·   C para volver'
            : p.mode === 'walk'
              ? 'F · Subir al auto'
              : Math.abs(p.speed) < 0.4
                ? 'F · Bajar del auto   ·   M · Mapa'
                : 'M · Mapa');
  }
  function advance(dt) {
    sim.step(dt, keys);
    dashboard();
    nav.update(dt);
    const bus = sim.control.current();
    sound?.update(explore.listener(), dt, !!(bus ? bus.doors.lighting : drive.lights)?.flashing, bus);
    elapsed += dt;
    if (elapsed >= 5) {
      checkpoint();
      elapsed = 0;
    }
  }
  function draw(now) {
    queued = false;
    if (paused()) return;
    if (!limiter.ready(now, session.cap)) {
      schedule();
      return;
    }
    const start = run || watch ? performance.now() : 0;
    const dt = last === undefined ? 0 : Math.min(0.1, (now - last) / 1000);
    if (settings.adaptive && scale.update((now - last) / 1000, session.cap)) resize();
    last = now;
    if (watch) stage = 'Simulación';
    reviewWeather?.advance(
      dt,
      keys,
      (value) => {
        el('weather').value = value;
        changeWeather(value);
      },
      explore.state()
    );
    advance(dt);
    const simulationMs = run || watch ? performance.now() - start : 0;
    if (watch) stage = 'Dibujo';
    present();
    if (watch) {
      stage = 'Interfaz';
      const gpuMs = deviceClock && deviceClock.count !== gpuReads ? deviceClock.current / 1e6 : undefined;
      gpuReads = deviceClock?.count;
      watch.sample(
        now,
        simulationMs,
        performance.now() - start - simulationMs,
        {
          ...engine.frameWork(),
          gpuMs,
          calls: engine.calls(),
          hour: settings.hour,
          night: settings.night,
          weather: el('weather').value,
        },
        observed,
        start
      );
      timing?.sample(gpuMs);
      trace?.finish(dt, observed.mode);
    }
    if (run) measure(now, performance.now() - start, simulationMs);
    mark ??= now;
    frames++;
    if (now - mark >= 500) {
      el('speed').lastElementChild.textContent = Math.round(((frames - 1) * 1000) / (now - mark)) + ' FPS';
      mark = now;
      frames = 1;
      hud();
    }
    schedule();
  }
  function updateTime(hour) {
    settings.hour = hour;
    if (!test) session.population.hour = hour;
    settings.night = engine.hour(hour);
    el('clock').textContent = el('hourLabel').textContent = time(hour);
    el('hour').value = Math.round(hour * 60);
    el('night').textContent = settings.night ? 'Día · N' : 'Noche · N';
  }
  function select(id, choices, value, onChange) {
    const control = el(id);
    for (const [key, name] of choices) control.add(new Option(name, key));
    control.value = value;
    control.onchange = () => {
      onChange(control.value);
      session.remember();
      present();
    };
  }
  function reset() {
    if (nav.active) return;
    inspection = 0;
    sim.control.exit();
    sim.reset(session.level, session.population);
    nav.reset();
    hud();
    checkpoint();
    present();
  }
  function pauseMenu() {
    if (!playing || nav.open) return;
    if (menu.open) {
      menu.close();
      return;
    }
    el('reset').disabled = el('vehicle').disabled = nav.active;
    showReport();
    menu.showModal();
    checkpoint();
    sync();
  }
  function toggle(code) {
    if (nav.active) return;
    keys.clear();
    inspection = 0;
    if (explore.toggle(code)) {
      monitor?.request();
      if (code === 'KeyF') sound?.door(explore.state().mode === 'drive');
      sim.step(0, keys);
      nav.update(0);
      checkpoint();
    }
    hud();
  }
  const density = () => sim.density(session.level, session.population);
  select(
    'population',
    profiles.slice(0, 4).map((p, i) => [i, p.name]),
    session.level,
    (v) => {
      session.level = +v;
      density();
    }
  );
  for (const key of ['people', 'cars']) {
    select(
      key,
      [['', 'Según nivel y hora'], ...profiles.slice(0, 4).map((p) => [p[key], p[key]])],
      session.population[key] ?? '',
      (v) => {
        session.population[key] = v ? Number(v) : undefined;
        density();
      }
    );
  }
  select('vehicle', Object.entries(vehicles), settings.vehicle, (v) => {
    checkpoint();
    const url = new URL(location.href);
    url.searchParams.set('vehicle', v);
    location.replace(url);
  });
  select('resolution', [], session.height, (v) => {
    scale.reset();
    session.height = +v;
    resize();
  });
  select('cap', [], session.cap, (v) => {
    session.cap = +v;
    scale.reset();
    resize();
  });
  if (el('carDetail')) {
    el('carDetail').parentElement.hidden = !['gt', 'taxi'].includes(settings.vehicle);
    select('carDetail', [], settings.carDetail, (v) => {
      settings.carDetail = +v;
      engine.carDetail(settings.carDetail);
    });
  }
  function changeWeather(v) {
    Object.assign(settings, weatherFlags(v));
    // The launch screen has no simulation clock. Select its initial sky
    // immediately, then use the same weight for the road and the mirror.
    engine.style(settings, playing);
    engine.wet(settings.wet);
    updateTime(settings.hour);
  }
  select('weather', [], settings.storm ? 'rain' : session.weather, changeWeather);
  if (!webgl && settings.stablePlay && !settings.solano) {
    const toggleAA = document.createElement('button');
    toggleAA.textContent = 'TAA · reinicia la vista';
    toggleAA.ariaPressed = String(engine.motionAA);
    toggleAA.onclick = () => {
      checkpoint();
      const url = new URL(location.href);
      url.searchParams.set('temporal', engine.motionAA ? '0' : '1');
      location.replace(url);
    };
    el('effects').append(toggleAA);
  }
  for (const [key, name] of Object.entries(effects)) {
    const button = document.createElement('button');
    button.textContent = name;
    if (key === 'msaa' && engine.motionAA) {
      button.disabled = true;
      button.textContent = settings.coverage ? 'MSAA 4× + TAA · prueba' : 'MSAA 4× · requiere desactivar TAA';
      button.ariaPressed = String(!!settings.coverage);
    } else button.ariaPressed = String(settings[key]);
    button.onclick = () => {
      settings[key] = !settings[key];
      button.ariaPressed = String(settings[key]);
      if (key === 'planar') engine.planar(settings.planar);
      else if (key === 'adaptive') {
        scale.reset();
        resize();
      } else engine.style(settings);
      session.remember();
      present();
    };
    el('effects').append(button);
  }
  if (settings.solano) {
    // Fixed midday render. Avoid presenting controls that this profile cannot honor.
    for (const id of ['night', 'hour', 'weather', 'cap']) el(id).disabled = true;
    for (const button of el('effects').querySelectorAll('button')) button.disabled = true;
    el('backend').textContent = 'Solano · WebGPU · MSAA 4×';
  }
  el('hour').oninput = () => {
    updateTime(Number(el('hour').value) / 60);
    present();
  };
  el('night').onclick = () => updateTime(settings.night ? 12 : 22);
  el('camera').onclick = () => {
    if (sim.control.current()) sim.control.key('KeyC');
    else toggle('KeyC');
  };
  el('reset').onclick = () => {
    reset();
    menu.close();
  };
  el('menu').onclick = pauseMenu;
  el('resume').onclick = () => menu.close();
  menu.onclose = () => {
    checkpoint();
    sync();
    world.focus();
  };
  addEventListener('keydown', (e) => {
    if (!playing || stopped || document.hidden || menu.open || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code !== 'KeyJ' && e.code !== 'KeyV') inspection = 0;
    if (
      !paused() &&
      !nav.active &&
      !e.target.matches('input,select') &&
      !e.repeat &&
      (sim.control.current() || e.code === 'KeyU') &&
      sim.control.key(e.code)
    ) {
      if (['KeyU', 'KeyG'].includes(e.code)) keys.clear();
      e.preventDefault();
      sim.step(0, keys);
      hud();
      return;
    }
    if (
      sim.control.current()?.transmission &&
      !paused() &&
      !nav.active &&
      !e.target.matches('input,select') &&
      /^(Key[WASD]|Arrow(Up|Down|Left|Right)|Space)$/.test(e.code)
    ) {
      e.preventDefault();
      if (!e.repeat) keys.add(e.code);
      return;
    }
    if (sim.control.current() && !['KeyN', 'KeyV', 'KeyP', 'Escape', 'KeyR'].includes(e.code)) return;
    if (nav.key(e)) {
      keys.clear();
      return;
    }
    if (e.target.matches('input,select') || e.repeat) return;
    if (explore.state().mode === 'drive' && drive.lights.press(e.code)) {
      e.preventDefault();
      dashboard();
      return;
    }
    if (e.code === 'KeyJ' && sim.castCameras.length > 0 && explore.state().mode === 'walk' && !nav.active) {
      keys.clear();
      do {
        inspection = (inspection + 1) % (1 + 2 * sim.castCameras.length);
      } while (inspection && !inspect(inspection));
      hud();
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      pauseMenu();
      return;
    }
    if (e.code === 'KeyH' && !paused() && explore.state().mode === 'drive') honk(sim.traffic);
    if (e.code === 'KeyF' || e.code === 'KeyC') toggle(e.code);
    if (e.code === 'KeyR') reset();
    if (e.code === 'KeyN') el('night').click();
    if (e.code === 'KeyV') document.body.classList.toggle('clean');
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => {
    keys.clear();
    resetReactions(sim.traffic);
  });
  addEventListener('resize', () => {
    resize();
    if (paused()) present();
  });
  addEventListener('pagehide', checkpoint);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) checkpoint();
    else monitor?.request();
    sync();
  });

  const glassWalk = manual && params.get('spot') === 'actitud';
  if (manual) sim.reset(session.level, session.population);
  if (glassWalk) {
    // Start outside the reflection threshold. Walk toward the shop with
    // ordinary input, leaving the car parked and the camera free.
    explore.restore({ mode: 'walk', walker: { x: -69.44, y: 158.75, heading: 2.51 } });
    if (explore.state().mode !== 'walk' || Math.abs(explore.state().x + 69.44) > 0.1)
      throw Error('No se pudo iniciar la caminata de Solano.');
    sim.step(0, keys);
    await sim.ready();
  }
  resize();
  updateTime(settings.hour);
  engine.setPose(explore.pose());
  el('status').textContent = 'Preparando la primera vista…';
  try {
    await firstView(engine.present(monitor?.check, startup.signal), test ? 300000 : 90000);
  } catch (error) {
    if (recover(error, true) || retrying) return;
    startup.abort(error);
    throw error;
  }
  if (firstViewError) throw firstViewError;
  if (retrying) return;
  hud();
  const continuing = !!save.saved;
  el('start').disabled = false;
  el('start').textContent = continuing ? 'Continuar' : 'Jugar';
  el('status').textContent = continuing
    ? 'Tu partida en Buceo'
    : 'WASD o flechas para conducir · Esc para configurar';
  if (reviewWeather) el('status').textContent = 'Prueba automática de lluvia · Recargá para repetir';
  if (glassWalk) el('status').textContent = 'Solano López · Caminá con W hacia ACTITUD y mirá la vidriera.';
  if (compatible) el('status').textContent += ' · ' + el('backend').textContent;
  el('fresh').hidden = !continuing;
  el('fresh').onclick = () => {
    save.clear();
    location.reload();
  };
  el('start').onclick = () => {
    playing = session.started = true;
    el('loading').remove();
    document.body.classList.remove('starting');
    sync();
    checkpoint();
    monitor?.request();
    world.focus();
  };
  readyMs = performance.now();
  timeline?.finish(readyMs);
  if (tracePlay && !webgl) {
    deviceClock = engine.gpu(true, timing);
    timing?.started(deviceClock);
    gpuReads = deviceClock?.count;
  }
  if (tracePlay) el('status').textContent = 'Diagnóstico de sesión activo · Esc para descargar el JSON';
  el('start').focus();
  if (test) {
    // Drive the same Rivera input sequence used by the lab without
    // importing its measurement or reporting UI into the game.
    let follow;
    window.study = {
      reviewWeather,
      // Step real input without a chase render when the review uses sim.view.
      tick(dt) {
        if (!paused()) advance(dt);
      },
      roster: sim.roster,
      busPose() {
        const b = sim.traffic.buses?.find((bus) => bus.model === 'diesel');
        if (!b) return null;
        const { x, y, heading } = b.body;
        return [x, y, b.mesh.position.y, heading];
      },
      reactions: () =>
        reactionFrame(sim.traffic).map(({ id, x, y, z, yaw, reason, actor, turn, startle, ragdoll }) => ({
          ragdoll,
          id,
          x,
          y,
          z,
          yaw,
          reason,
          actor,
          turn,
          startle,
        })),
      // Keep one simulation and one temporal history for a full shot.
      async passage(tick, camera, steps = 2) {
        if (!follow || tick === 0) {
          sim.reset(2);
          await sim.ready();
          follow = route(sim);
        }
        if (camera) {
          const [x, y, tx, ty, lift] = camera;
          const z = sim.walkHeight(x, y) + lift;
          // Keep the streaming focus on the pedestrian throughout the fixed steps.
          const observer = { ...sim.drive.state(), mode: 'drone', x, y, z };
          for (let i = 0; i < steps; i++) sim.step(1 / 60, new Set(), observer);
          const pose = [x, y, z, tx, ty, z];
          return { ...(await sim.view(pose)), pose };
        }
        follow(tick / 60);
        await sim.ready();
        present();
        return { ...sim.stats(), chase: explore.pose() };
      },
      driveReview: (ticks) => driveReview(sim, settings, ticks),
      async frame(index, seconds, level, start = null) {
        if (index !== -1) throw Error('Expected a driving sample');
        sim.reset(level);
        if (start && !drive.restore(start)) throw Error('Obstructed study start');
        const forward = new Set(['KeyW']);
        for (let i = 0; i < Math.round(seconds * 60); i++)
          sim.step(1 / 60, start ? forward : routeKeys(i, drive.model, drive.car.wet));
        nav.update(0);
        await sim.ready();
        present();
        hud();
        return { ...sim.stats(), chase: explore.pose() };
      },
      view: sim.view,
      stats: sim.stats,
      work: () => ({ ...engine.frameWork(), calls: engine.calls() }),
      async settle() {
        await sim.ready();
        present();
        return sim.stats();
      },
      observer: explore.state,
      portraits: sim.portraitCameras,
      async keyframe(dt) {
        if (!paused()) advance(dt);
        present();
        hud();
        return sim.stats();
      },
    };
    if (params.get('route') === 'rivera') reviewButton(sim, settings);
    window.ready = true;
  }
}
