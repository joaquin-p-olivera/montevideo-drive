import { busControl } from './bus-control.js';
import { centerSun, districtVisuals } from './film.js';
import { createNavigator } from './navigator.js';
import { createDrive } from './drive.js';
import { heroBody } from './hero.js';
import { createActors } from './actors.js';
import { rig, visibility } from './blocks.js';
import { district } from './district.js';
import { neighborhood } from './neighborhood.js';
import { babylon, prepareGPU } from './engine.js';

export async function buceo(canvas, settings, timeline) {
  const pilot = {
    session: settings.session,
    stablePlay: settings.stablePlay,
    solano: settings.solano,
    coveredWires: settings.stablePlay && !settings.webgl,
    ...districtVisuals(settings),
    showcase: settings.showcase,
    storefront: settings.storefront ? { tenant: settings.storefront, room: settings.interior } : null,
    blockSites: settings.integratedBlock ? [] : null,
    vehicle: settings.integral ? settings.vehicle : 'gt',
    integral: !!settings.integral,
    createRig: rig,
    createActors,
    visibility,
    neighborhood,
  };
  // Let the browser acquire the device during transfer of the common grid.
  const early = pilot.integral && settings.preparePipelines && pilot.solano === undefined;
  const started = performance.now();
  const [data, device, body] = await Promise.all([
    district(true, pilot),
    prepareGPU(canvas, pilot.integral, settings.webgl, !!settings.session, settings.directResolve),
    early ? heroBody(pilot) : null,
  ]);
  timeline?.mark('districtJoin');
  if (body) pilot.heroBody = body;
  if (settings.tracePlay) pilot.loadTimes = { districtMs: performance.now() - started };
  const drive = (pilot.drive = createDrive(
    pilot.city,
    pilot.ground,
    pilot.start,
    pilot.integral,
    pilot.storefront?.anchor
  ));
  let clock = 0,
    level = settings.session?.level ?? 1,
    population = settings.session?.population;
  let control,
    flying = false;
  pilot.update = (dt, observer) => {
    clock += dt;
    drive.lights.advance(dt, drive.car);
    const player = drive.state();
    const seat = control?.view();
    const personal = !observer && !seat;
    observer ??= seat
      ? { ...player, mode: 'drone', x: seat.eye[0] - 116, y: 188 - seat.eye[2], z: seat.eye[1] + 15 }
      : pilot.explore?.state();
    pilot.actors.update(dt, player, level, population, observer, pilot.explore?.walker());
    // A bus takes over the camera while the player's car stays parked.
    // Keep one bounded return area across the entire bus/drone excursion.
    const away = !!seat || (personal && observer?.mode === 'drone');
    if (pilot.rig.place(player, clock, level, observer) || away !== flying) {
      flying = away;
      const center = pilot.rig.focus;
      pilot.view.select(center, level, center.y - pilot.rig.shadowFocus.y, away);
      centerSun(pilot.light, pilot.rig.shadowFocus, pilot.shadowResolution);
    }
    pilot.sky?.update(player, clock, control?.current());
  };
  const engine = await babylon(canvas, data, settings.ssr, { ...settings, enhanced: true }, device, timeline);
  control = busControl(pilot.actors.traffic, {
    graph: pilot.actors.traffic.graph,
    ground: drive.car.ground,
    get vehicles() {
      const car = drive.car;
      return [
        ...pilot.actors.vehicles,
        ...(pilot.city.coastBodies ?? []),
        { ...car.vehicleShape, x: car.pos.x, y: car.pos.y, heading: car.heading },
      ];
    },
  });
  engine.wet(settings.wet);
  const triangles =
    data.groups.reduce((n, g) => n + g.indices.length / 3, 0) +
    (pilot.city.tiles ?? []).reduce((n, g) => n + (g.roof + g.mark) / 3, 0);
  const stats = () => ({
    ...engine.stats(),
    ...(pilot.showcase ? { showcase: true } : {}),
    ...(settings.detailedPlay ? { playDetails: true } : {}),
    ...(pilot.riveraDetail ? { riveraModels: pilot.riveraModels?.stats() ?? null } : {}),
    ...(pilot.film ? { film: pilot.film } : {}),
    ...(pilot.wardrobe?.commuter?.stats ? { civilian: pilot.wardrobe.commuter.stats() } : {}),
    ...(pilot.wardrobe?.resident?.stats ? { resident: pilot.wardrobe.resident.stats() } : {}),
    ...(pilot.wardrobe?.runner
      ? { volume: true, playerTriangles: (pilot.wardrobe?.runner.data.indices.length ?? 0) / 3 }
      : {}),
    level,
    triangles,
    player: drive.state(),
    clock,
    ...pilot.view.stats(),
    ...pilot.rig.stats(),
    ...pilot.actors.stats(),
    ...(pilot.missingPavement || pilot.missingMasonry ? { districtReady: false } : {}),
    facades: pilot.facades,
  });
  const reset = (load = level, counts) => {
    population = counts;
    level = load;
    clock = 0;
    drive.reset();
    pilot.explore?.reset();
    pilot.actors.reset();
    pilot.update(0);
  };
  function step(dt, keys, observer) {
    drive.car.wet = settings.storm ? 1 : settings.wet ? 0.65 : 0;
    if (!control.current()) (pilot.explore ?? drive).step(dt, keys);
    else control.step(dt, keys);
    pilot.update(dt, observer);
  }
  async function view([x, y, z, lx, ly, lz], trafficStep = 0) {
    const position = (x, y, z) => [x + 116, z - 15, 188 - y];
    const eye = position(x, y, z);
    const observer = { ...drive.state(), mode: 'drone', x, y, z };
    pilot.rig.place(drive.state(), clock, level, observer);
    // Review cameras can advance traffic without briefly switching back to the car.
    pilot.actors.update(trafficStep, drive.state(), level, population, observer, null);
    pilot.view.select(pilot.rig.focus, level, pilot.rig.focus.y - pilot.rig.shadowFocus.y);
    await pilot.view.ready?.();
    const light = pilot.light;
    if (pilot.shadowResolution) centerSun(light, pilot.rig.shadowFocus, pilot.shadowResolution);
    else {
      light.position.copyFrom(light.direction).scaleInPlace(-105);
      light.position.addInPlace(pilot.rig.shadowFocus);
    }
    engine.setPose({ eye, aim: position(lx, ly, lz), fov: Math.PI / 3 });
    if (pilot.scene?.isReady()) {
      engine.draw();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    } else await engine.present();
    return stats();
  }
  const saved = pilot.session?.save.saved;
  if (saved && drive.restore(saved.car, true)) {
    pilot.explore.restore(saved);
    pilot.update(0);
    await pilot.view.ready();
  }
  const nav = pilot.integral
    ? createNavigator({ pilot, scene: pilot.scene, drive, explore: pilot.explore })
    : null;
  function density(load, counts) {
    level = load;
    population = counts;
    pilot.actors.reset();
    pilot.update(0);
    nav?.reset();
  }
  return {
    engine,
    drive,
    stats,
    reset,
    step,
    view,
    roster: () => pilot.urban?.snapshot() ?? [],
    walkHeight: (x, y) => pilot.ground.heightAt(x, y),
    density,
    // Expose only camera coordinates for the deterministic street review.
    castCameras:
      pilot.urban?.cameras ??
      [pilot.wardrobe?.commuter?.camera, pilot.wardrobe?.resident?.camera].filter(Boolean),
    portraitCameras() {
      return ['commuter', 'resident'].flatMap((name) => {
        const m = pilot.scene?.getMeshByName('Buceo ' + name);
        if (!m?.isEnabled()) return [];
        const x = m.position.x - 116,
          y = 188 - m.position.z,
          z = m.position.y + 15;
        const yaw = m.rotation.y,
          scale = m.scaling.y;
        return [
          {
            name,
            pose: [
              x + 1.24 * Math.cos(yaw),
              y + 1.24 * Math.sin(yaw),
              z + 1.61 * scale,
              x,
              y,
              z + 1.35 * scale,
            ],
          },
        ];
      });
    },
    control,
    traffic: pilot.actors.traffic,
    ready: () => pilot.view.ready?.(),
    explore: pilot.explore,
    nav,
  };
}
