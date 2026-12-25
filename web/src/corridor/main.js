import streetPin from './street-pin.json';
import { loadReviewed, streetIndex } from './reviewed.mjs';
import pin from './reviewed-pin.json';
import * as Geo from '../geometry/index.js';
import { Car, Input } from '../player.js';
import { CarFleet, MovingFleet, CAR_COLORS, loadCarModels } from '../cars.js';
import { wheelPose } from '../wheel-contact.js';
import { FramePacer, GAME_FPS } from '../frame-pacer.mjs';
import { DynamicResolution, initialScale } from '../frame-budget.js';
import { createStream } from './stream.mjs';
import { CorridorGround } from './ground.mjs';
import { CorridorMetrics } from './metrics.mjs';
import { landscape } from './landscape.js';
import { dashboard } from './dashboard.js';
import { profiler17 } from './profiler17.js';
import { options, itinerary, advance, duration } from './trial.mjs';

const el = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const test = params.get('test') === '1';
const { level, stage, ultra, fixed, effects, stagedLoader } = options(params);
const origin = [573856, 6140256, 0];
const [ox, oy] = origin;
const along = (heading, v) => [Math.cos(heading) * v, Math.sin(heading) * v];

async function json(url) {
  const res = await fetch(url);
  if (!res.ok) throw Error('HTTP ' + res.status);
  return res.json();
}

async function boot() {
  const url = new URL('./corredor/world.json', location.href);
  el('variant').textContent =
    stage +
    ' · ' +
    (fixed ? 'Escala fija' : level === 4 ? 'Ultra' : 'Referencia') +
    (effects.startsWith('skip-') ? ' · sin ' + effects.slice(5) : '');
  const [catalog, data, models] = await Promise.all([
    json(url),
    json(new URL('route.json', url)),
    loadCarModels('./models', true, level >= 3 ? { type: 'suv', version: window.BUILD_ID } : null),
  ]);
  const streets = params.get('regional') === 'streets' && level >= 2;
  const requested = level >= 2 && (params.get('regional') === '1' || (streets && !catalog.integration));
  let streetFacades;
  if (streets) {
    try {
      streetFacades = await streetIndex(url, streetPin, catalog);
      el('variant').textContent +=
        ([...streetFacades.values()].some((row) => row.estimate)
          ? ' · Frentes medidos y estimados en '
          : ' · Frentes medidos en ') +
        streetFacades.size +
        ' sectores';
    } catch (error) {
      console.warn('Street facades unavailable', error);
      el('variant').textContent += ' · Sin detalle de calle';
    }
  }
  const reviewed = requested ? await loadReviewed(url, pin, catalog) : null;
  if (requested)
    el('variant').textContent += reviewed
      ? ' · ' + reviewed.count + ' fachadas revisadas'
      : ' · Fachadas base';
  if (reviewed || streetFacades) {
    const credit = document.createElement('a');
    credit.href = 'https://creativecommons.org/licenses/by-sa/4.0/';
    credit.textContent = 'Mapillary contributors · CC BY-SA 4.0';
    document.querySelector('footer').append(' · ', credit);
  }
  const trip = itinerary(data);
  let route = trip.outbound;
  const point = (s) => route.sample(s, 1.4);
  const { labRenderer } = await import('../lab-renderer.js');
  const renderer = await labRenderer({
    canvas: el('view'),
    antialias: true,
    powerPreference: ultra ? 'high-performance' : 'default',
    preserveDrawingBuffer: test,
  });
  const camera = new Geo.View(58, 1, 0.12, 430);
  const scene = new Geo.Assembly();
  const ground = new CorridorGround();
  const car = new Car(ground.local(origin), scene, models.suv.player ?? models.suv, 'suv');
  document.documentElement.dataset.vehicle = 'suv';
  const pilot = car.loadPilot();
  const input = new Input(renderer.domElement);
  const colors = route.traffic(0).map((p) => CAR_COLORS[p.id % CAR_COLORS.length]);
  const fleet =
    level >= 3
      ? new MovingFleet(models.sedan, colors)
      : new CarFleet(models.sedan.far ?? models.sedan, colors.length, { colors });
  scene.add(...fleet.meshes);
  const profiler = profiler17(renderer);
  const metrics = new CorridorMetrics();
  const pacer = new FramePacer();
  let dynamic,
    world,
    finished = false;
  function resize() {
    const ratio = initialScale(
      Math.min(devicePixelRatio, ultra && !fixed ? 2 : 1.25),
      innerWidth,
      innerHeight
    );
    renderer.setPixelRatio(ratio);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    world?.effects?.resize(innerWidth, innerHeight, ratio);
    if (dynamic) {
      dynamic.max = ratio;
      dynamic.reset();
    }
    if (world && finished) draw(0);
  }
  resize();
  world = ultra
    ? await (
        await import('./world17.js')
      ).world17(
        {
          renderer,
          scene,
          camera,
          ground,
          car,
          origin,
          route,
          measure: profiler.measure,
        },
        level
      )
    : await landscape(scene, renderer);
  if (world.effects && !fixed && !test)
    dynamic = new DynamicResolution(renderer, world.effects, renderer.getPixelRatio(), true);
  addEventListener('resize', resize);
  const hud = dashboard(trip.outbound, stage);
  const stream = createStream({
    catalog,
    reviewed,
    streetFacades,
    url,
    scene,
    origin,
    ground,
    ultra: stagedLoader,
    onTiming: profiler.onTiming,
    onAttach(group, task) {
      world.style(group, task);
      hud.attach(group, task);
    },
    onMounted: world.mounted,
    onDetach(group, task) {
      world.detach?.(group, task);
      hud.detach(group);
    },
  });
  let progress = 0,
    elapsed = 0,
    blocked = false,
    started = false,
    guided = false,
    closed = false;
  let resetting = true,
    previous,
    raf,
    lastIdle = -Infinity,
    lap = 1,
    endurance = false;
  const position = () => [car.pos.x + ox, car.pos.y + oy];
  const physics = () => document.documentElement.dataset.physics;

  // Guided sampling uses the real wheel heights and chase camera. Only
  // manual steering runs the Rapier drivetrain.
  function pose(p, speed, reverse = false) {
    car.pos.set(p.x - ox, p.y - oy);
    car.heading = p.heading + (reverse ? Math.PI : 0);
    car.v = speed;
    const { pitch, roll, z } = wheelPose(car.ground, car.pos.x, car.pos.y, car.heading, car.axles);
    car.z = z;
    car.mesh.position.set(car.pos.x, z, -car.pos.y);
    car.mesh.rotation.set(roll, car.heading, pitch, 'YZX');
    if (car.wheels) {
      car.wheels.place(0, car.wheelDistance, 0);
      car.wheels.commit(1);
    }
  }
  function draw(dt) {
    const [east, north] = position();
    car.applyCamera(camera, dt);
    camera.updateMatrixWorld();
    let count = 0;
    for (const p of route.traffic(elapsed)) {
      if (p.alpha < 0.1 || Math.hypot(p.x - east, p.y - north) > 205 || !ground.readyAt(p.x, p.y)) continue;
      const x = p.x - ox,
        y = p.y - oy;
      if (level >= 3) {
        const { z, pitch, roll } = wheelPose(car.ground, x, y, p.heading, fleet.axles);
        fleet.setPose(p.id, x, y, z, p.heading, camera.position, pitch, roll, elapsed * p.speed);
      } else fleet.setPose(count++, x, y, ground.heightAt(p.x, p.y), p.heading);
    }
    if (level < 3) for (const mesh of fleet.meshes) mesh.count = count;
    fleet.commit();
    world.follow(car.mesh.position, dt, dynamic?.pressure);
    if (world.effects) world.effects.render(dt, dynamic?.pressure);
    else profiler.measure('color', () => renderer.render(scene, camera));
  }
  function record(delta, render, reverse = lap % 2 === 0) {
    const state = stream.snapshot();
    if (render) draw(Math.min(0.05, delta));
    const profile = profiler.end();
    metrics.sample(delta, state, {
      blocked,
      fixed,
      endurance,
      profile: render ? profile : null,
      stage,
      effects,
      lap,
      progress,
      reverse,
      guided,
    });
    if (started && endurance && metrics.seconds + 1e-7 >= duration) {
      finished = true;
      car.v = 0;
      el('guide').disabled = true;
      el('intro').textContent = 'Exportá los resultados antes de repetir la prueba.';
      el('trial').hidden = false;
      el('trial').textContent = 'Repetir 15 min';
    }
    if (!render) return;
    const [east, north] = position();
    hud.update({
      east,
      north,
      heading: car.heading,
      speed: car.speedKmh,
      progress,
      state,
      blocked,
      metrics,
      physics: physics(),
      guided,
      started,
      route,
      lap,
      endurance,
      finished,
    });
    if (started && !finished) dynamic?.update(delta, GAME_FPS, profile.gpuMs);
  }
  function snapshot() {
    const state = stream.snapshot(),
      [east, north] = position();
    return {
      stream: state,
      metrics: metrics.snapshot(),
      ready: state.ready,
      groundReady: state.groundReady,
      blocked,
      east,
      north,
      speed: car.v,
      progress,
    };
  }
  function go(s, reverse = false, render = true) {
    profiler.begin();
    const p = point(s),
      now = performance.now();
    const dt = previous === undefined ? 0 : (now - previous) / 1000;
    previous = now;
    blocked = !ground.readyAt(p.x, p.y);
    if (!blocked) {
      progress = p.s;
      car.camInit = false;
      pose(p, 0, reverse);
    }
    stream.update(...position(), along(p.heading, reverse ? -18 : 18));
    record(dt, render && !blocked, reverse);
    return snapshot();
  }
  async function close() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    removeEventListener('resize', resize);
    car.drive?.dispose?.();
    await stream.close();
    world.dispose?.();
    profiler.dispose();
    renderer.dispose();
  }
  addEventListener('pagehide', (e) => {
    if (!e.persisted) close();
  });

  function reset(s) {
    resetting = true;
    progress = s;
    blocked = false;
    elapsed = 0;
    finished = false;
    metrics.reset(stream.snapshot());
    profiler.reset();
    pacer.reset();
    world.effects?.reset();
    const p = point(s);
    car.place(p.x - ox, p.y - oy, p.heading);
    stream.update(p.x, p.y, along(p.heading, 12));
  }
  function start(auto, long = false) {
    if (resetting) return;
    if (long) {
      lap = 1;
      route = trip.outbound;
      if (started) reset(0);
    }
    if (auto && !resetting) {
      const p = point(progress);
      if (!ground.readyAt(p.x, p.y)) reset(progress);
      else {
        car.place(p.x - ox, p.y - oy, p.heading);
        pose(p, 0);
        world.effects?.reset();
      }
    }
    if (!started) {
      metrics.reset();
      pacer.reset();
      profiler.reset();
      started = true;
    }
    endurance = long;
    guided = auto;
    el('play').hidden = true;
    el('trial').hidden = long;
    el('trial').textContent = '15 min';
    el('guide').setAttribute('aria-pressed', String(auto));
    el('guide').textContent = auto ? 'Tomar el volante · G' : 'Recorrido guiado · G';
    el('intro').textContent = long
      ? 'Ida y vuelta automática · Tomar el volante termina la prueba.'
      : 'WASD o flechas · Espacio para frenar · R para volver a la ruta';
    document.activeElement.blur();
  }
  function drive(dt) {
    if (
      guided &&
      input.down('KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space')
    )
      start(false);
    if (guided) {
      if (endurance && progress >= route.length) {
        const other = trip.leg(lap + 1);
        const p = other.sample(0, 1.4);
        if (ground.readyAt(p.x, p.y)) {
          route = other;
          lap++;
          progress = 0;
          car.place(p.x - ox, p.y - oy, p.heading);
          pose(p, 0);
          world.effects?.reset();
        } else {
          blocked = true;
          return;
        }
      }
      const { point: next, speed } = advance(route, progress, car.v, dt);
      blocked = !ground.readyAt(next.x, next.y);
      if (blocked) car.v = 0;
      else {
        if (car.wheels) car.wheelDistance += next.s - progress;
        progress = next.s;
        pose(next, speed);
      }
    } else {
      const [east, north] = position();
      const [dx, dy] = along(car.heading, (car.v < 0 ? -1 : 1) * (3 + dt * Math.abs(car.v)));
      blocked = !ground.readyAt(east + dx, north + dy);
      car.update(dt, input);
      progress = route.project(...position()).s;
    }
    elapsed += dt;
    stream.update(...position(), along(car.heading, blocked && guided ? 12 : car.v));
  }
  function frame(now) {
    if (closed) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden || finished) return;
    if (!started && !resetting && now - lastIdle < 500) return;
    lastIdle = now;
    let delta = pacer.sample(now);
    if (delta === null) return;
    if (resetting) {
      const state = stream.snapshot();
      el('retry').hidden = !Object.keys(state.errors).length;
      // Let the adjacent streets finish before initializing the GPU passes.
      // Retries for nonessential layers stay available while driving.
      if (
        (stagedLoader && state.pending.length && el('retry').hidden) ||
        !state.ready ||
        physics() === 'loading'
      ) {
        el('notice').hidden = false;
        el('notice').textContent = el('retry').hidden ? 'Preparando sector…' : 'No se pudo cargar el sector';
        return;
      }
      el('notice').hidden = true;
      pose(point(progress), 0);
      resetting = false;
      car.mesh.visible = true;
      el('play').disabled = el('guide').disabled = el('trial').disabled = el('csv').disabled = false;
      if (!started)
        el('intro').textContent =
          '2,15 km por 11 sectores. Probá una pasada o medí la estabilidad durante 15 minutos.';
      delta = 0;
    }
    profiler.begin();
    if (started) drive(Math.min(0.05, delta));
    record(started ? delta : 0, true);
    if (test) {
      cancelAnimationFrame(raf);
      renderer.scene.executeWhenReady(() => {
        if (!closed) draw(0);
      });
      // Rehearse the timed state machine without waiting 15 minutes in CI.
      // No drawing or real-time FPS claims in these synthetic steps.
      function simulate() {
        if (!endurance) start(true, true);
        for (let i = 0; i < 24 && !finished; i++) {
          profiler.begin();
          drive(1 / GAME_FPS);
          record(1 / GAME_FPS, false);
          if (blocked) break;
        }
        return { ...snapshot(), finished };
      }
      window.corridor = {
        snapshot,
        go,
        point,
        close,
        simulate,
        csv: () => metrics.csv(),
        length: route.length,
      };
    }
  }
  el('play').onclick = () => start(false);
  el('guide').onclick = () => start(!guided);
  el('trial').onclick = () => start(true, true);
  el('retry').onclick = () => stream.retry();
  el('csv').onclick = () => hud.exportCSV(metrics.csv());
  addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'F3') {
      e.preventDefault();
      el('toggle').click();
    }
    if (e.code === 'KeyG' && !finished) start(!guided);
    if (e.code === 'KeyR' && started) {
      if (endurance) start(true, true);
      else reset(progress >= route.length - 3 ? 0 : progress);
    }
  });
  document.addEventListener('visibilitychange', () => pacer.reset());
  reset(0);
  await pilot;
  raf = requestAnimationFrame(frame);
}

boot().catch((error) => {
  console.error(error);
  el('intro').textContent = 'No pudimos iniciar el recorrido. Revisá tu conexión y volvé a intentar.';
  el('retry').hidden = false;
  el('retry').onclick = () => location.reload();
});
