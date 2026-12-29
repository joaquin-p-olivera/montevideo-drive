import { vehicles, selectedVehicle } from './vehicles.js';
import { comparisons } from './effects.js';
import { preferences, persist, driveSize } from './preferences.js';
import { cadence } from './cadence.js';
import { profiles } from './profiles.js';
import { buceo } from './pilot.js';
import { poses, shot } from './look.js';
import { benchmark, levels, route } from './stress.js';
import { results } from './measurement.js';

const $ = (key) => document.querySelector(key);
const params = new URLSearchParams(location.search);
const test = params.has('test');
const integral = params.get('renderer') === 'integral';
const settings = {
  ...(integral
    ? {
        integral,
        night: params.has('night'),
        storm: false,
        bounce: true,
        ao: true,
        aa: true,
        shadows: true,
        bloom: true,
      }
    : {}),
  ssr: integral ? params.get('ssr') === '1' : params.get('ssr') !== '0',
  planar: params.get('plane') !== '0',
  wet: params.get('wet') !== '0',
  graded: params.get('grade') !== '0',
};
const storage = () => localStorage;
const {
  cap: initialCap,
  height: initialHeight,
  level: initialLevel,
  cars,
  people,
  ...effects
} = preferences(integral && !test ? storage : () => null);
if (integral) {
  settings.vehicle = selectedVehicle(params.get('vehicle'));
  settings.hour = settings.night ? 22 : 12;
  for (const [key, value] of Object.entries(effects)) {
    const param = { graded: 'grade', planar: 'plane' }[key] ?? key;
    if (!params.has(param)) settings[key] = value;
  }
}
const keys = new Set();
const driveKeys = new Set([
  'KeyX',
  'KeyW',
  'KeyS',
  'KeyA',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);
if (integral) for (const k of ['KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight']) driveKeys.add(k);
const next = () => new Promise((resolve) => requestAnimationFrame(resolve));
const more = { eye: [18, 1.78, -3], aim: [-6, 9, -13], fov: 1.12 };
const names = [...poses.map((p) => p[0]), 'More'];

async function run() {
  if (test) document.body.classList.add('clean');
  $('#variant').href = '?renderer=v2';
  $('#variant').textContent = 'Ver Babylon v2';
  $('#switch').href = '?renderer=webgl';
  $('#switch').textContent = 'Babylon · WebGL 2';
  if (integral) {
    document.body.classList.add('integral');
    $('#variant').textContent = 'Comparar con v3';
    $('#switch').href = './';
    $('#switch').textContent = 'Juego estable';
    $('#driveLink').hidden = true;
    $('#stress').textContent = 'Prueba completa · 2 min';
  }
  $('#status span').textContent = 'Preparando Buceo y el tráfico…';
  const start = performance.now();
  const sim = await buceo($('canvas'), settings);
  const { drive, engine } = sim;
  const save = results(true, integral);
  let manualLevel = initialLevel,
    height = initialHeight;
  const limiter = cadence();
  const population = { cars, people };
  let cap = integral ? initialCap : 0;
  function remember() {
    if (integral && !test) persist(storage, { ...settings, ...population, level: manualLevel, height, cap });
  }
  function resize() {
    if (!integral || !height) {
      engine.resize();
      return;
    }
    const canvas = $('canvas');
    engine.resolution(true, ...driveSize(canvas.clientWidth, canvas.clientHeight, height));
  }
  const options = ['night', 'storm', 'ao', 'bounce', 'shadows', 'bloom', 'aa'];
  const apply = (key) => {
    settings[key] = !settings[key];
    if (key === 'night') settings.hour = settings.night ? 22 : 12;
    if (key === 'storm' && settings.storm && !settings.wet) engine.wet((settings.wet = true));
    engine.style(settings);
    place();
  };
  if (integral) {
    $('#options').hidden = false;
    for (const [value, name] of Object.entries(vehicles)) $('#vehicle').add(new Option(name, value));
    $('#vehicle').value = settings.vehicle;
    $('#vehicle').onchange = (e) => {
      const url = new URL(location.href);
      url.searchParams.set('vehicle', e.target.value);
      location.assign(url.href);
    };
    $('#hour').oninput = (e) => {
      settings.hour = Number(e.target.value) / 60;
      settings.night = engine.hour(settings.hour);
      controls();
      schedule();
    };
    $('#resolution').value = height;
    $('#resolution').onchange = (e) =>
      change(() => {
        height = Number(e.target.value);
        resize();
      });
    $('#cap').value = cap;
    $('#cap').onchange = (e) => {
      cap = Number(e.target.value);
      remember();
      limiter.reset();
    };
    const names = ['Noche', 'Lluvia', 'Oclusión', 'Rebote solar', 'Sombras', 'Bloom', 'Antialiasing'];
    for (const [i, k] of options.entries()) {
      const button = document.createElement('button');
      button.id = k;
      button.textContent = names[i];
      button.onclick = () => change(() => apply(k));
      $('#effects').append(button);
    }
    for (const id of ['wet', 'plane', 'grade', 'ssr']) $('#effects').append($('#' + id));
    for (const kind of ['cars', 'people']) {
      const select = $('#' + kind);
      select.add(new Option('Según nivel', ''));
      for (const profile of profiles.slice(0, 4)) select.add(new Option(profile[kind], profile[kind]));
      select.value = population[kind] ?? '';
      select.onchange = () =>
        change(() => {
          population[kind] = Number(select.value) || undefined;
          sim.reset(manualLevel, population);
        });
    }
    for (const [i, p] of profiles.slice(0, 4).entries()) {
      $('#population').add(new Option(p.name + ' · ' + [105, 157, 218, 260][i] + ' m', i));
    }
    $('#population').value = manualLevel;
    $('#population').onchange = (e) =>
      change(() => {
        manualLevel = Number(e.target.value);
        sim.reset(manualLevel, population);
      });
  }
  let still = names[params.get('i')] !== undefined ? Number(params.get('i')) : -1;
  let busy = false,
    last = 0,
    queued = false,
    paused = false,
    frames = 0,
    mark = 0;
  $('#engine').textContent = engine.name;
  $('#lab').hidden = false;
  $('#help').textContent = 'WASD o flechas · Espacio frena · R reinicia · H oculta';
  $('#play').textContent = 'Conducir';
  if (integral) $('#help').textContent = 'F · A pie   C · Dron   M · Mapa   T · Taxi   H · Ocultar';
  $('#plane').hidden = $('#grade').hidden = false;
  function place() {
    engine.setPose(still < 0 ? (sim.explore ?? drive).pose() : still === 4 ? more : shot(still));
  }
  function controls() {
    for (const [id, k] of [
      ['wet', 'wet'],
      ['plane', 'planar'],
      ['grade', 'graded'],
      ['ssr', 'ssr'],
    ]) {
      $('#' + id).ariaPressed = String(settings[k] && (id !== 'plane' || settings.wet));
    }
    if (integral) {
      const minutes = Math.round(settings.hour * 60);
      $('#hour').value = minutes;
      $('#timeLabel').textContent = [Math.floor(minutes / 60), minutes % 60]
        .map((v) => String(v).padStart(2, '0'))
        .join(':');
      for (const k of options) $('#' + k).ariaPressed = String(settings[k]);
      $('#bounce').disabled = settings.night || settings.storm;
      $('#wet').disabled = settings.storm;
    }
    $('#plane').disabled = !settings.wet;
    $('#play').ariaPressed = String(still < 0);
    Array.from($('#poses').children, (b, i) => {
      b.ariaPressed = String(still === i);
    });
    $('#pause').textContent = paused ? 'Continuar' : 'Pausar';
    const url = new URL(location.href);
    for (const [key, val] of Object.entries({
      wet: settings.wet,
      ssr: settings.ssr,
      grade: settings.graded,
      plane: settings.planar,
    }))
      url.searchParams.set(key, +val);
    url.searchParams.set('renderer', integral ? 'v3' : 'v2');
    url.searchParams.set('i', still >= 0 && still < 4 ? still : 0);
    if (integral) {
      url.searchParams.delete('night');
      if (still === 4) url.searchParams.set('i', '4');
      if (still < 0) url.searchParams.delete('i');
    }
    $('#variant').href = url.href;
  }
  function draw(now) {
    queued = false;
    if (busy || document.hidden) return;
    if (sim.nav?.open) {
      last = frames = 0;
      mark = now;
      keys.clear();
      schedule();
      return;
    }
    if (!paused && !limiter.ready(now, cap)) {
      schedule();
      return;
    }
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    if (!paused) sim.step(dt, keys);
    sim.nav?.update(paused ? 0 : dt);
    place();
    engine.draw();
    const p = (sim.explore ?? drive).state();
    frames++;
    if (now - mark >= 500) {
      const label =
        p.message ||
        (p.mode === 'walk'
          ? 'A pie'
          : p.mode === 'drone'
            ? 'Dron'
            : Math.round(Math.abs(p.speed) * 3.6) + ' km/h');
      $('#speed').textContent =
        label +
        ' · ' +
        Math.round((frames * 1000) / (now - mark)) +
        ' FPS' +
        (p.edge ? ' · Límite del piloto' : '');
      frames = 0;
      mark = now;
    }
    if (!paused) schedule();
  }
  function schedule() {
    if (!test && !queued && !busy) {
      queued = true;
      requestAnimationFrame(draw);
    }
  }
  function resume() {
    limiter.reset();
    last = frames = 0;
    mark = performance.now();
    controls();
    schedule();
  }
  function lock(value) {
    busy = value;
    keys.clear();
    for (const n of document.querySelectorAll('header,footer,#lab,#options')) n.inert = value;
  }
  async function change(fn) {
    if (busy) return;
    lock(true);
    try {
      fn();
      place();
      await engine.present();
      remember();
    } finally {
      lock(false);
      resume();
    }
  }
  function reset(view = -1) {
    keys.clear();
    still = view;
    sim.reset(manualLevel, population);
    sim.nav?.reset();
    paused = false;
    resume();
  }
  function pause() {
    keys.clear();
    paused = !paused;
    resume();
  }
  $('#play').onclick = () => reset();
  $('#reset').onclick = () => reset();
  $('#pause').onclick = pause;
  for (const [i, name] of names.entries()) {
    const b = document.createElement('button');
    b.textContent = name;
    b.onclick = () => reset(i);
    $('#poses').append(b);
  }
  $('#wet').onclick = () => change(() => engine.wet((settings.wet = !settings.wet)));
  $('#plane').onclick = () => change(() => engine.planar((settings.planar = !settings.planar)));
  $('#grade').onclick = () =>
    change(() => (integral ? apply('graded') : engine.grade((settings.graded = !settings.graded))));
  $('#ssr').onclick = () => {
    if (integral) return change(() => apply('ssr'));
    engine.ssr((settings.ssr = !settings.ssr));
    controls();
    schedule();
  };
  document.addEventListener('keydown', (e) => {
    if (busy || e.metaKey || e.ctrlKey || e.altKey) return;
    if (sim.nav?.key(e)) {
      keys.clear();
      if (!sim.nav.open) resume();
      return;
    }
    if ($('#report').open) return;
    if (integral && !e.repeat && ['KeyC', 'KeyF'].includes(e.code)) {
      keys.clear();
      still = -1;
      sim.explore.toggle(e.code);
      sim.step(0, keys);
      resume();
      return;
    }
    if (e.code === 'KeyH' && !e.repeat) document.body.classList.toggle('clean');
    if (integral && e.code === 'KeyN' && !e.repeat) change(() => apply('night'));
    if (e.code === 'KeyP' && !e.repeat) pause();
    if (e.code === 'KeyR' && !e.repeat) reset();
    if (!driveKeys.has(e.code) || (e.target.matches?.('select,input') && e.code.startsWith('Arrow'))) return;
    e.preventDefault();
    if (still >= 0) {
      still = -1;
      controls();
    }
    if (!paused) keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
  document.addEventListener('visibilitychange', () => {
    keys.clear();
    if (!busy) resume();
  });
  window.addEventListener('resize', () => {
    if (!busy) {
      resize();
      schedule();
    }
  });
  const progress = $('#progress');
  async function measure(fixed, quality = false, compare = false) {
    if (busy) return;
    lock(true);
    sim.nav?.suspend(true);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const escape = (e) => {
      if (e.code === 'Escape') cancel();
    };
    window.addEventListener('resize', cancel);
    document.addEventListener('visibilitychange', cancel);
    document.addEventListener('keydown', escape);
    if (integral) document.body.classList.add('testing');
    progress.hidden = false;
    const rows = [];
    try {
      const levelsToRun = fixed && !quality ? (integral ? [0, 1, 2, 3, 4] : [0, 1, 2]) : [manualLevel];
      const sequence = compare
        ? comparisons(settings).map((c) => ({ ...c, level: manualLevel }))
        : levelsToRun.map((level) => ({ level, style: settings }));
      const batch = Date.now();
      if (quality || compare) engine.resolution(true, 1920, 1080);
      for (const { level, style, name } of sequence) {
        const profile = profiles[level];
        let label = integral ? profile.name : levels[level];
        if (compare) {
          label = name + ' · 1080p';
          engine.planar(style.planar);
          engine.style(style);
        } else if (quality) label += ' · 1080p · 30 FPS';
        else if (fixed) {
          label += ' · ' + profile.height + 'p';
          engine.resolution(true, profile.width, profile.height);
        }
        progress.textContent = label + ' · Preparando…';
        const config = { ...style, planar: style.planar && style.wet };
        if (integral) {
          Object.assign(config, { fixed, loadMs, batch });
          if (quality || !fixed) config.population = { ...population };
          if (quality) config.targetFps = 30;
          if (compare) config.comparison = name;
        }
        const row = await benchmark(
          sim,
          level,
          config,
          (i, t) => {
            progress.textContent = label + ' · ' + t + ' s · Esc cancela';
          },
          controller.signal
        );
        rows.push(row);
      }
      save(rows);
      progress.hidden = true;
    } catch (error) {
      if (integral && rows.length) save(rows);
      progress.textContent = error.message;
      setTimeout(() => {
        if (!busy) progress.hidden = true;
      }, 5200);
    } finally {
      window.removeEventListener('resize', cancel);
      document.removeEventListener('visibilitychange', cancel);
      document.removeEventListener('keydown', escape);
      if (compare) {
        engine.planar(settings.planar);
        engine.style(settings);
      }
      resize();
      lock(false);
      document.body.classList.remove('testing');
      sim.reset(manualLevel, population);
      sim.nav?.suspend(false);
      resume();
    }
    return rows;
  }
  if (integral) {
    resize();
    if (manualLevel !== 1 || cars || people) sim.reset(manualLevel, population);
  }
  place();
  await engine.present();
  const loadMs = Math.round(performance.now() - start);
  $('#status').hidden = true;
  $('#measure').disabled = false;
  $('#measure').onclick = () => measure(false);
  $('#stress').onclick = () => measure(true);
  if (integral) $('#effectTest').onclick = () => measure(false, false, true);
  if (integral) $('#qualityTest').onclick = () => measure(true, true);
  resume();
  if (test) {
    let advance = route(sim);
    window.study = {
      stats: sim.stats,
      measure,
      view: sim.view,
      observer: () => sim.explore?.state(),
      async frame(i, t = 0, level = 1) {
        if (i < 0) {
          if (!t) {
            sim.reset(level);
            advance = route(sim);
          }
          advance(t);
        } else engine.setPose(i === 4 ? more : shot(i, t));
        await sim.ready();
        sim.nav?.update(0);
        engine.draw();
        await next();
        await next();
        return sim.stats();
      },
      async option(name) {
        if (name === 'wet') engine.wet((settings.wet = !settings.wet));
        else if (name === 'planar') engine.planar((settings.planar = !settings.planar));
        else apply(name);
        await engine.present();
        return sim.stats();
      },
      async load(level) {
        sim.reset(level);
        engine.setPose(drive.pose());
        await engine.present();
        return sim.stats();
      },
      async keyframe(seconds) {
        sim.step(seconds, keys);
        sim.nav?.update(seconds);
        place();
        engine.draw();
        await next();
        return sim.stats();
      },
    };
    console.log('ready', JSON.stringify(sim.stats()));
    window.ready = true;
  }
}
run().catch((error) => {
  console.error(error.stack || error);
  $('#status span').textContent = error.message + ' Podés volver al juego estable.';
  document.body.classList.remove('clean');
  if (test) window.failed = true;
});
