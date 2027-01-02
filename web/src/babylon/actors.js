import { shadowBatch } from './cascade-culling.js';
import { prepareTraffic } from '../traffic-kernel.mjs';
import { FleetSurface } from './fleet-surfaces.js';
import { personalSpace } from './personal-space.js';
import { playerAwareness } from './player-awareness.js';
import { extent, instanceView } from './instance-view.js';
import { trafficSteps } from './cadence.js';
import { startWalking } from '../sidewalk-behavior.mjs';
import { loadTorino } from './torino.js';
import { busDoors } from '../bus-doors.js';
import { busRenderer } from './cutcsa.js';
import { articulate, updateReactions, resetReactions } from './pedestrian-reactions.mjs';
import { trafficLamps } from './traffic-lamps.js';
import { urbanDensity } from '../urban-density.mjs';
import { streetBodies, cargoHardware, streetContact, demister, cabin, occupant } from './street-fleet.js';
import { districtCast } from './district-cast.js';
import { FleetFinish } from './fleet-finish.js';
import { preparePlates } from '../car-finishes.js';
import { distantCar } from '../distant-cars.js';
import { buceoTraffic, vehiclesByLoad, peopleByLoad } from './buceo-traffic.js';
import { Mesh, VertexData, PBRMaterial, Vector3 } from '@babylonjs/core';
import { parking } from './parking.js';
import { Fleet } from './fleet.js';
import { Traffic } from '../traffic.js';
import { Pedestrians } from '../pedestrians.js';
import { streetModels } from './vehicle-streams.js';
import { buildCarModel } from '../carmodels.js';
import { roadSampler } from '../wheel-contact.js';
import { vehicleContact } from '../vehicle-contact.mjs';

const pilotVehicles = [4, 8, 14],
  pilotPeople = [8, 20, 40];
const range = ([x, y]) => Math.hypot(x + 108, y - 191);
const rivera = 'AV GRAL RIVERA';

export function pavedWalkway(pts, pavement) {
  const result = [];
  function append(x, y, z) {
    const surface = pavement(x, y);
    result.push([x, y, Math.abs(surface - z) < 0.9 ? surface : z]);
  }
  for (let i = 1; i < pts.length; i++) {
    const [x, y, z] = pts[i - 1],
      [dx, dy, dz] = pts[i].map((v, k) => v - pts[i - 1][k]);
    const count = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 1.5));
    for (let j = 0; j < count; j++) {
      const t = j / count,
        u = x + t * dx,
        v = y + t * dy,
        h = z + t * dz;
      append(u, v, h);
    }
  }
  // The half-open intervals above omit the pivot at the end of the path.
  append(...pts.at(-1));
  return result;
}

// Keep an extra road beyond the pilot so the routes can turn back out of
// view. Only use directed routes supported by the current street survey.
function population(props, models, signals, ground, arrays, integral, shape, urban) {
  const density = integral ? vehiclesByLoad : pilotVehicles,
    walkers = integral ? peopleByLoad : pilotPeople;
  const network = props.network.filter((r) => r.direction && r.pts.some((p) => range(p) < 210));
  const traffic = integral
    ? buceoTraffic(props.network, models, signals, ground, props.stops)
    : new Traffic(network, models, signals, density.at(-1), ground, [], false, Fleet);
  const lanes = traffic.graph.routes.filter(({ edge }) => edge.length > 25);
  const proximity = ({ edge: { a, b, rules } }) =>
    Math.hypot((a.x + b.x) / 2 + 108, (a.y + b.y) / 2 - 191) - (rules.name === rivera ? 60 : 0);
  lanes.sort((a, b) => proximity(a) - proximity(b));
  // Alternate approaches, reserving the two nearest Rivera lanes for
  // oncoming traffic and a leader well ahead of the player's start.
  const cars = traffic.cars.slice();
  if (!integral)
    cars.forEach((car, i) => {
      const { edge, forward } = lanes[i];
      // Stagger departures at the two turns on the 520-tick filmed route.
      // The same traffic, signals and collision solver run under manual input.
      let along = 0.36 + 0.1 * (i % 4);
      if (edge.rules.name === rivera) along = forward ? 0.69 : 0.18;
      if (edge.rules.name.includes('SOLANO LOPEZ')) {
        if (Math.hypot(edge.a.x + 97.92, edge.a.y - 201.6) < 1 && edge.b.y < edge.a.y)
          along = forward ? 0.9 : 0.29;
        if (Math.hypot(edge.a.x + 34.42, edge.a.y - 116.59) < 1 && !forward) along = 0.75;
      }
      Object.assign(car, { edge, forward, s: edge.length * along, v: edge.speed });
    });
  const player = { vehicle: shape, mesh: { visible: true }, pos: { x: 0, y: 0 } };
  const parked = integral ? parking(props, traffic.graph, models, ground) : null;
  traffic.attachPlayer(player);
  const paths = integral ? props.walkways : props.walkways.filter((pts) => pts.some((p) => range(p) < 170));
  // Registered walkways can span a whole block with just two samples.
  // Densify against the repaired pavement once. Reject residual roof hits.
  const pavement = roadSampler({ road_pos: arrays.sidewalk_pos, road_idx: arrays.sidewalk_idx });
  const detailed = paths.map((pts) => pavedWalkway(pts, pavement));
  const people = new Pedestrians(
    detailed,
    Math.max(...walkers),
    traffic,
    integral ? props.lights : [],
    arrays
  );
  if (urban) people.space = personalSpace();
  people.barriers = (props.containers ?? []).map(([x, y, h, heading]) => ({
    x: x + 116,
    z: 188 - y,
    base: h - 15,
    heading,
    half: 1,
    width: 0.65,
    height: 1.45,
  }));
  people.supportHeight = (x, z) => {
    const east = x - 116,
      north = 188 - z;
    const height = pavement(east, north) ?? ground.roadAt?.(east, north);
    return height === undefined ? undefined : height - 15;
  };
  // Advance the complete crowd, but only solve articulated poses within a
  // top-down window around the driver, including a margin for reflections.
  const camera = { position: new Vector3() };
  let altitude;
  // Cover the full 105 m draw radius for the urban cast. Keep the old window for studies.
  // Test the walker sphere against all six planes without a scene camera.
  const halfWidth = urban ? 105 : 70;
  const inWindow = (p, radius) =>
    Math.abs(p.x - camera.position.x) <= halfWidth + radius &&
    Math.abs(p.z - camera.position.z) <= halfWidth + radius &&
    p.y >= altitude - 160 - radius &&
    p.y <= altitude - 0.1 + radius;
  inWindow.halfWidth = halfWidth;
  if (integral) {
    for (const p of people.people) {
      const len = p.path.lengths.at(-1);
      if (!p.path.dir && len > 30) p.s = Math.max(14, Math.min(len - 14, p.s));
    }
  }
  // Use the recorded sidewalk from the TaTa corner towards Espinosa.
  const storefront = people.paths.find(
    ({ pts: [a, b] }) => Math.hypot(a[0] + 99.81, a[1] - 191.65) < 1 && b[0] < a[0]
  );
  if (storefront) Object.assign(people.people[0], { path: storefront, s: 11, dir: -1, side: 0 });
  const crowd = people.people.slice();
  if (urban) {
    crowd.forEach(startWalking);
    urban.seed(crowd);
  }
  const starts = cars.map((c) => ({ ...c, body: { ...c.body } }));
  const seeds = crowd.map((p) => ({ ...p }));
  const vehicles = [];

  // Start during the green window for the initial Rivera approach.
  let initial = 0;
  while (initial < 46 && signals.stateAt(-97.92, 201.6, [0.85, 0.53], initial) !== 'green') initial++;
  let time, active;
  function reset() {
    people.space?.reset();
    resetReactions(traffic);
    active = -1;
    time = initial;
    vehicles.length = 0;
    parked?.reset();
    let seed = 99;
    traffic.rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (const fleet of traffic.fleets.values()) fleet.distant.fill(0);
    for (const [i, car] of cars.entries()) {
      const { body, ...state } = starts[i];
      Object.assign(car, state, { deflection: null, waitingAt: null, yellowStop: false, distance: 0 });
      if (car.doors) {
        car.doors = busDoors(car.model);
        car.transmission = undefined;
        car.service = undefined;
      }
      Object.assign(car.body, body);
    }
    crowd.forEach((p, i) => Object.assign(p, seeds[i]));
  }
  reset();
  function update(dt, state, level = 1, population, observer = state, walker) {
    player.pos.x = state.x;
    player.pos.y = state.y;
    player.heading = state.heading;
    player.v = state.speed;
    player.parked = !!walker;
    traffic.walker = walker;
    camera.position.set(observer.x, observer.z, -observer.y);
    if (integral) altitude = ground.heightAt(observer.x, observer.y) + 80;
    if (level !== active) {
      reset();
      active = level;
      const pool = integral ? cars : cars.slice(0, density[level]);
      const available = pool.filter(
        (c) => !vehicleContact(state.x, state.y, state.heading, c.body, player.vehicleShape)
      );
      const selected = urbanDensity(
        available,
        crowd,
        { cars: density[level], people: walkers[level] },
        population
      );
      traffic.cars = selected.cars;
      people.people = selected.people;
      vehicles.push(...traffic.cars.map((c) => c.body));
      if (parked) vehicles.push(...parked.bodies);
    }
    // Limit advancement per traffic snapshot even on a slow software GPU.
    const steps = trafficSteps(dt);
    for (let i = 0; i < steps; i++) {
      time += dt / steps;
      traffic.update(dt / steps, time, camera.position);
      people.update(dt / steps, time, camera, integral ? inWindow : false);
    }
    signals.update(time);
  }
  return {
    traffic,
    people,
    vehicles,
    update,
    reset,
    parked,
    get elapsed() {
      return time - initial;
    },
    get clock() {
      return time;
    },
  };
}

// Merge pieces with identical finishes once, decoding normalized GLB
// attributes from the survey streams. Keep shader-selected body parts on separate tints.
function geometry(parts, finish) {
  const detail = [];
  const data = new VertexData();
  const positions = [],
    normals = [],
    indices = [],
    colors = [];
  for (const [kind, [g, tint = [1, 1, 1], part]] of parts.entries()) {
    const { position: p, normal: n, color: c, bodyPart } = g.attributes;
    const base = positions.length / 3;
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      normals.push(n.getX(i), n.getY(i), n.getZ(i));
      let value = 1;
      if (finish === 'trim') {
        const uv = g.attributes.uv;
        detail.push(uv?.getX(i) ?? 0, uv?.getY(i) ?? 0, kind > 3 ? 0 : kind);
      } else if (finish === 'paint') {
        // Road film collects on rocker panels and behind the wheel arches.
        const dirt = Math.max(0, 1 - p.getY(i) / 0.66);
        value -= dirt * (0.32 + 0.14 * Math.sin(13 * p.getX(i) + 4 * p.getZ(i)));
      } else if (finish === 'glazing') {
        // Cooler sky on the shoulders, sheltered tint at the belt line.
        value = 0.62 + 0.36 * Math.max(0, n.getY(i)) + 0.24 * Math.max(0, p.getY(i) - 0.87);
      } else if (finish === 'rolling') {
        const r = g.attributes.rubberCoord;
        if (r) {
          const radius = Math.hypot(r.getX(i), r.getY(i));
          if (radius > 0.69) {
            const shoulder = Math.min(1, Math.abs(r.getZ(i)));
            value = 0.42 + 0.28 * shoulder + 0.105 * Math.cos(85 * radius);
          } else value = 0.85 + 0.36 * Math.abs(n.getZ(i));
        }
      } else if (finish === 'wheels') {
        const r = g.attributes.rubberCoord;
        if (r && Math.hypot(r.getX(i), r.getY(i)) > 0.69)
          value = 0.69 + 0.18 * Math.cos(85 * Math.hypot(r.getX(i), r.getY(i)));
      }
      colors.push(
        (c?.getX(i) ?? 1) * tint[0] * value,
        (c?.getY(i) ?? 1) * tint[1] * value,
        (c?.getZ(i) ?? 1) * tint[2] * value,
        1
      );
    }
    for (let k = 0; k < (g.index?.count ?? p.count); k++) {
      const i = g.index?.getX(k) ?? k;
      if (part === undefined || bodyPart.getX(i) === part) indices.push(base + i);
    }
  }
  Object.assign(data, { positions, normals, colors, indices });
  if (detail.length) data.finishDetail = detail;
  return data;
}

// Soft contact under the chassis. Offset in the vehicle's tilted frame.
function contact(length = 2.43, width = 1.07) {
  const data = new VertexData();
  const positions = [],
    normals = [],
    colors = [],
    indices = [];
  function pad(x, z, length, width, opacity) {
    for (const [scale, alpha] of [
      [0, 0.84],
      [0.74, 0.68],
      [1, 0],
    ]) {
      for (let i = 0; i < 24; i++) {
        const a = (i * Math.PI) / 12;
        const round = (x) => Math.sign(x) * Math.sqrt(Math.abs(x));
        const k = positions.length / 3;
        positions.push(
          x + length * scale * round(Math.cos(a)),
          0.034,
          z + width * scale * round(Math.sin(a))
        );
        normals.push(0, 1, 0);
        colors.push(0.01, 0.01, 0.01, alpha * opacity);
        const next = i === 23 ? k - 23 : k + 1;
        if (scale > 0) indices.push(k - 24, next, k, k - 24, next - 24, next);
      }
    }
  }
  pad(0, 0, length, width, 1);
  Object.assign(data, { positions, normals, colors, indices });
  return data;
}

function batch(scene, name, data, source, colors, radius, integral, parked, close, cast, view) {
  const bounds = view && extent(data.positions);
  const casts = name !== 'contact' && name !== 'lamp';
  const mesh = new Mesh('npc-' + name, scene);
  data.applyToMesh(mesh);
  const mat = (mesh.material = new PBRMaterial(mesh.name, scene));
  mat.backFaceCulling = false;
  mat.metallic = name === 'paint' ? 0.48 : name === 'trim' ? 0.19 : 0;
  mat.roughness = name === 'paint' ? 0.24 : name === 'glass' ? 0.12 : name === 'person' ? 0.84 : 0.53;
  // Thin-instance paint shares a single coat per batch. Keep the far
  // fleet inexpensive and preserve the existing trim and tyre materials.
  if (integral && name === 'paint') {
    mat.metallic = 0.32;
    mat.roughness = 0.3;
    if (close) {
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.88;
      mat.clearCoat.indexOfRefraction = 1.5;
      mat.clearCoat.roughness = 0.115;
      new FleetSurface(mat);
    }
  }
  if (integral && name === 'glass') {
    mat.metallic = 0.18;
    if (close === 'cabin') {
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.alpha = 0.56;
      mat.needDepthPrePass = true;
      mat.useRadianceOverAlpha = true;
    }
    mat.roughness = close ? 0.115 : 0.175;
    mat.environmentIntensity = close ? 1.04 : 0.76;
    if (close) new FleetSurface(mat, { glass: true });
  }
  mat.unlit = name === 'lamp' || name === 'contact';
  mesh.receiveShadows = !mat.unlit;
  if (name === 'contact') {
    mesh.hasVertexAlpha = true;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  }
  const matrix = new Float32Array(
    source.instanceMatrix.array.length + (parked?.instanceMatrix.array.length ?? 0)
  );
  let labels;
  if (data.finishDetail) {
    labels = new Float32Array(matrix.length / 16);
    mesh.setVerticesData('fleetPart', data.finishDetail, false, 3);
    mesh.thinInstanceSetBuffer('fleetSerial', labels, 1, false);
    new FleetFinish(mat, close.finish);
  }
  if (integral && name === 'wheels') {
    mat.roughness = 0.74;
    mat.metallic = 0.09;
  }
  const tint = colors ? new Float32Array(matrix.length / 4).fill(1) : null;
  if (integral && name === 'paint' && tint) mesh.metadata = { reflectionBatch: { matrix, tint } };
  mesh.doNotSyncBoundingInfo = true;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.thinInstanceSetBuffer('matrix', matrix, 16, false);
  if (casts) shadowBatch(mesh, matrix, bounds);
  if (tint) mesh.thinInstanceSetBuffer('color', tint, 4, false);
  let nearby;
  function pack(input, attributes, player, count) {
    const poses = input.instanceMatrix.array;
    for (let i = 0; i < input.count; i++) {
      if (name === 'person' && cast?.replaced.has(input === cast.torso ? i : i >> 1)) continue;
      const offset = i * 16;
      const x = poses[offset + 12],
        z = poses[offset + 14];
      if (
        (x - player.x) ** 2 + (z + player.y) ** 2 > radius ** 2 ||
        (!integral && (x + 108) ** 2 + (z + 191) ** 2 > 196 ** 2)
      )
        continue;
      if (input === source) nearby++;
      if (view?.skip(poses, offset, bounds, casts)) continue;
      if (labels) {
        const tile = (input === source ? close.moving : close.parked)?.getX(i) ?? i;
        labels[count] = (input === source ? 1 : -1) * (1 + (tile % 128));
      }
      const dest = count * 16;
      for (let k = 0; k < 16; k++) matrix[dest + k] = poses[offset + k];
      matrix[dest + 12] += 116;
      matrix[dest + 13] -= 15;
      matrix[dest + 14] += 188;
      if (tint) {
        tint[count * 4] = attributes.getX(i);
        tint[count * 4 + 1] = attributes.getY(i);
        tint[count * 4 + 2] = attributes.getZ(i);
      }
      count++;
    }
    return count;
  }
  return (player) => {
    nearby = 0;
    const moving = pack(source, colors, player, 0);
    const count = parked ? pack(parked, parked.instanceColor, player, moving) : moving;
    mesh.setEnabled(count > 0);
    // Scene.isReady checks disabled meshes too. Keep the instance shader
    // layout when a bucket empties. setEnabled(false) suppresses the draw.
    mesh.thinInstanceCount = Math.max(1, count);
    if (count) {
      mesh.thinInstanceBufferUpdated('matrix');
      if (tint) mesh.thinInstancePartialBufferUpdate('color', count, 0);
      if (labels) mesh.thinInstancePartialBufferUpdate('fleetSerial', count, 0);
    }
    return nearby;
  };
}

export async function createActors(
  scene,
  city,
  ground,
  props,
  signals,
  integral = false,
  shape = 'sedan',
  texture,
  detailBody,
  district = false,
  street = false,
  wardrobe,
  volume = false,
  urban = null,
  clipInstances = false
) {
  const finish = { lights: 0 };
  if (integral && texture) {
    const plates = {};
    preparePlates(plates);
    finish.atlas = texture(plates.map.image);
  }
  const [loaded] = await Promise.all([streetModels(), prepareTraffic()]);
  // Reuse the already decoded hero GLB for matching parked and moving
  // vehicles. Loading all four high-resolution models would add 6 MB.
  if (integral && loaded[shape] && detailBody) loaded[shape].detail = detailBody;
  const bodiesReady = !street || (await streetBodies(loaded));
  if (!bodiesReady) console.warn('Street fleet incomplete, retaining the available bodies');
  const cast = district
    ? await districtCast(scene, loaded, wardrobe, urban).catch((error) => {
        console.warn('District actors unavailable', error);
        return urban;
      })
    : urban;
  const types = ['sedan', 'suv', 'hatch'];
  if (integral) types.push('van', 'pickup', 'wagon');
  const models = {};
  for (const type of types) {
    const model = (models[type] = loaded[type] ?? buildCarModel(type));
    model.extendedLod = volume && model.districtLod;
    model.far = integral && loaded[type] ? distantCar(type) : buildCarModel(type, false);
  }
  const sim = population(props, models, signals, ground, city.arrays, integral, shape, urban);
  const { people, traffic } = sim;
  if (cast) cast.torso = people.torso;
  const buses = [];
  for (const driver of traffic.buses ?? []) {
    const asset =
      driver.model === 'diesel' && texture
        ? await loadTorino().catch((error) => {
            console.warn('Torino unavailable', error);
            return null;
          })
        : null;
    const show = busRenderer(scene, driver, texture, geometry, contact, asset);
    buses.push((observer) => show(observer, traffic.cars.includes(driver), finish.lights));
  }
  const uploads = [];
  const view = clipInstances ? instanceView() : null;
  const draw = (kind, data, source, colors, radius, parked, close) =>
    batch(scene, kind, data, source, colors, radius, integral, parked, close, cast, view);
  let near = 0,
    far = 0,
    visiblePeople = 0,
    visibleParked = 0;
  const shadow = contact();
  let districtSedans = 0,
    districtVans = 0;
  const nearby = { suv: 0, hatch: 0 };
  for (const [type, group] of traffic.fleets) {
    const contactMesh = street ? Object.assign(new VertexData(), streetContact(group.axles, volume)) : shadow;
    const stationary = sim.parked?.groups.get(type).fleet;

    for (const [lod, { parts, body: paint }] of group.batches.entries()) {
      const distant = lod === 1;
      const piece = (key) => (key === 'body' && parts.running ? parts.running.chassis : parts[key]);
      const parked = stationary?.batches[lod].body;
      const colors = draw(
        'paint',
        geometry([[paint.geometry]], integral && !distant ? 'paint' : null),
        paint,
        paint.instanceColor,
        156,
        parked,
        !distant
      );
      uploads.push((player) => {
        const n = colors(player);
        if (street && lod === 2 && Object.hasOwn(nearby, type)) nearby[type] = n + (parked?.count ?? 0);
        if (cast && type === 'sedan' && lod === 2) districtSedans = n + (parked?.count ?? 0);
        if (cast && type === 'van' && lod === 0) districtVans = n + (parked?.count ?? 0);
        if (distant) far += n;
        else near += n;
      });
      const body = [
        [piece('body')],
        [piece('rear'), [1, 0.045, 0.045]],
        [piece('front')],
        [piece('plate'), [0.78, 0.79, 0.8]],
      ];
      // The atlas indexes the first four pieces. Keep hardware untextured.
      if (street && cast && type === 'van' && lod === 0) body.push([cargoHardware()]);
      const closeGlass = (volume || wardrobe || urban) && lod === 2;
      const fitted = (volume || urban) && closeGlass && ['sedan', 'suv', 'hatch'].includes(type);
      if (fitted) {
        body.push([cabin(type)]);
        // Only the live fleet supplies transforms. Parked cars share the
        // cabin and glazing but never receive the seated silhouette.
        if (urban) uploads.push(draw('driver', geometry([[occupant(type)]]), paint, null, 36));
      }
      if (closeGlass) {
        const strips = demister(piece('glass'));
        if (strips) body.push([strips]);
      }
      const panes = [[piece('glass'), [0.046, 0.08, 0.107]]];
      if (distant) body.push(...panes);
      else
        uploads.push(
          draw(
            'glass',
            geometry(panes, closeGlass ? 'glazing' : null),
            paint,
            null,
            156,
            parked,
            fitted ? 'cabin' : !!closeGlass
          )
        );
      const labels =
        finish.atlas && !distant
          ? { finish, moving: group.batches[lod].plate, parked: stationary?.batches[lod].plate }
          : null;
      uploads.push(draw('trim', geometry(body, labels ? 'trim' : null), paint, null, 156, parked, labels));
      if (!distant) uploads.push(draw('contact', contactMesh, paint, null, 60, parked));
    }
    const wheels = group.wheels;
    uploads.push(
      draw(
        'wheels',
        geometry([[wheels.geometry]], volume ? 'rolling' : integral ? 'wheels' : null),
        wheels,
        null,
        64,
        stationary?.wheels
      )
    );
  }
  const torso = people.torso;
  const { skinTint, hairTint } = torso.geometry.attributes;
  [torso.instanceColor, skinTint, hairTint].forEach((attribute, i) => {
    const upload = draw('person', geometry([[torso.geometry, undefined, i]]), torso, attribute, 105);
    uploads.push((player) => {
      visiblePeople = upload(player);
    });
  });
  for (const part of people.meshes.slice(1))
    uploads.push(draw('person', geometry([[part.geometry]]), part, part.instanceColor, 105));
  if (integral) {
    const { stream, update } = trafficLamps(traffic.cars.length);
    for (const car of traffic.cars) car.lampPose = new Float32Array(16);
    const upload = draw('lamp', VertexData.CreateBox({ size: 1 }), stream, stream.instanceColor, 48);
    uploads.push((observer) => {
      update(traffic.cars, observer);
      upload(observer);
    });
  }
  for (const lamp of signals.lamps)
    uploads.push(draw('lamp', geometry([[lamp.geometry]]), lamp, lamp.instanceColor, 190));

  // In Play the final camera is chosen after simulation (including a bus
  // seat or a review camera). Pack from the original streams on every draw,
  // even when the camera turns without a simulation tick.
  let lastObserver;
  function submit(planes, sun, cones, receivers, mirrors) {
    if (!lastObserver) return;
    view?.begin(planes, sun, cones, receivers, mirrors);
    near = far = 0;
    for (const upload of uploads) upload(lastObserver);
  }
  return {
    traffic,
    submit,
    visibility: view?.stats,
    awareness: urban ? playerAwareness(people, traffic, props.lamps ?? []) : null,
    vehicles: sim.vehicles,
    parkedBodies: sim.parked?.bodies ?? [],
    finish,
    reset: sim.reset,
    update(dt, player, level = 1, population, observer = player, walker) {
      sim.update(dt, player, level, population, observer, walker);
      const reactions = updateReactions(people, observer, sim.clock, player.braking);
      people.impactVehicles ??= [];
      people.impactVehicles.length = 0;
      if (reactions.some((p) => p.hit || (urban?.enableMotors && p.encounter?.balance))) {
        const add = (b) => {
          if (!b || Math.abs(b.x - observer.x) > 32 || Math.abs(b.y - observer.y) > 32) return;
          const x = b.x + 116,
            z = 188 - b.y;
          const base = people.supportHeight(x, z);
          if (Number.isFinite(base))
            people.impactVehicles.push({
              x,
              z,
              base,
              heading: b.heading,
              half: b.half,
              width: b.width,
              height: 0.84,
            });
        };
        for (const b of sim.vehicles) add(b);
        const driver = traffic.player;
        if (driver?.mesh.visible && !driver.parked)
          add({ ...driver.vehicleShape, ...driver.pos, heading: driver.heading });
      }
      wardrobe?.street?.update(observer, sim.elapsed, level);
      cast?.update(people, observer, sim.clock, level);
      articulate(people, reactions, cast?.replaced);
      visibleParked = sim.parked?.select(observer) ?? 0;
      for (const show of buses) show(observer);
      lastObserver = observer;
      if (!view) submit();
    },
    stats: () => ({
      cars: traffic.cars.length,
      moving: traffic.cars.filter((c) => c.v > 1).length,
      people: people.people.length,
      near,
      far,
      visiblePeople: visiblePeople + (urban?.visibleCount ?? cast?.replaced.size ?? 0),
      ...(district
        ? {
            districtReady: !!(cast && loaded.sedan?.districtLod && loaded.van && bodiesReady),
            districtWalkers: cast?.replaced.size ?? 0,
            ...(wardrobe ? { skinnedWalkers: cast?.skinned ?? 0 } : {}),
            districtSedans,
            districtVans,
          }
        : {}),
      ...(street ? { nearbyBodies: { ...nearby } } : {}),
      parked: sim.parked?.bodies.length ?? 0,
      visibleParked,
    }),
  };
}
