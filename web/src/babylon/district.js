import { streetMask } from './exposure.js';
import { parcelColors } from './yards.js';
import { panelUV, shelterTint } from './survey-finish.js';
import { promenade } from './promenade.js';
import { loadCore } from './sectors.js';
import { mappedFronts } from './mapped-fronts.js';
import { vehicleShape } from './vehicles.js';
import { coastalTerrain, coastBodies } from './terrain.js';
import { beachAccess } from '../beach.js';
import { buildParador, buildRamblaWall } from '../rambla.js';
import { retail, shopLayers, towerBands } from './fronts.js';
import { sedan } from './sedan.js';
// CPU adapter for the current survey. No renderer is created here. Both
// backends receive the same right-handed, metre-based triangle streams.
import * as T from 'three';
import { assetBytes } from './asset-streams.js';
import { decodeCity, Ground } from '../data.js';
import { buildPalms } from '../palms.js';
import { gradeVerge, solanoDetails, riveraPalms, verdiWalls } from '../solano.js';
import { solanoWalk } from '../solano-walk.js';
import { flattenSetbacks } from '../ground-repair.js';
import { roadSampler, wheelPose } from '../wheel-contact.js';
import { playerModel } from './vehicle-streams.js';
import { buildCables, buildFurniture } from '../furniture.js';
import { TrafficLights } from '../traffic.js';
import { buildContainers, buildLamps, buildTrees, pruneTrees } from '../props.js';
import { buildingLayers, streetLayers } from './streetscape.js';
import { distantCity } from './horizon.js';
import { clouds } from './clouds.js';
import { faceUp, buildBalconies } from '../world.js';
import { preparePlates } from '../car-finishes.js';
import { displayAtlas, displayBays } from '../rivera-lab/display.js';
import { treeTextures } from '../tree-textures.js';

const inside = (x, z, r) => (x + 108) ** 2 + (z + 191) ** 2 < r * r;
const origin = [-116, 15, -188];
export function roadPoint(u, v, h) {
  // Along and across Rivera. Positive v points to the shop side.
  return [u * Math.cos(0.559) + v * Math.sin(0.559), h, -u * Math.sin(0.559) + v * Math.cos(0.559)];
}
const id = new T.Matrix4(),
  white = new T.Color(0xffffff);
const p = new T.Vector3(),
  n = new T.Vector3(),
  c = new T.Color(),
  rotation = new T.Matrix3();
// Keep the many material/cell buckets in typed buffers during full-map
// construction. Release spare capacity before retaining CPU descriptors.
class Channel {
  constructor(Type) {
    this.values = new Type(128);
    this.length = 0;
  }
  push(a, b, c, d) {
    const i = this.length,
      n = arguments.length;
    if (i + n > this.values.length) {
      const next = new this.values.constructor(this.values.length * 2);
      next.set(this.values);
      this.values = next;
    }
    this.values[i] = a;
    if (n > 1) this.values[i + 1] = b;
    if (n > 2) this.values[i + 2] = c;
    if (n > 3) this.values[i + 3] = d;
    this.length += n;
  }
  finish(compact = false) {
    if (compact) return Uint16Array.from(this.values.subarray(0, this.length));
    return this.values.slice(0, this.length);
  }
}

function batcher(tiled = false, integral = false) {
  const groups = new Map();
  function add(kind, g, m = id, tint = white, map = null, r = 0, tile = 0) {
    // Bucket triangles by their first vertex. Keep long edges intact and
    // let Babylon bound the real geometry rather than assuming a cell size.
    // The 10 m DTM uses a single indexed draw behind the entire district.
    const split =
      tiled &&
      kind !== 'sky' &&
      kind !== 'distant-land' &&
      kind !== 'open-water' &&
      (integral || !kind.startsWith('atlas'));
    const batches = new Map();
    function batch(key) {
      if (!groups.has(key)) {
        const channel = (Type = Float32Array) => (integral ? new Channel(Type) : []);
        groups.set(key, {
          kind,
          map,
          positions: channel(),
          normals: channel(),
          colors: channel(),
          uv: channel(),
          indices: channel(Uint32Array),
        });
      }
      const entry = { b: groups.get(key), ids: new Map() };
      batches.set(key, entry);
      return entry;
    }
    const { position, normal, color, uv } = g.attributes;
    const index = g.index?.array;
    const count = index?.length ?? position.count;

    rotation.getNormalMatrix(m);
    for (let j = 0; j < count; j += 3) {
      const first = index ? index[j] : j;
      if (!integral && r && !inside(position.getX(first), position.getZ(first), r)) continue;
      let key = kind;
      if (split) {
        p.fromBufferAttribute(position, first).applyMatrix4(m);
        key += ':' + Math.round((p.x + 108) / 84) + ':' + Math.round((p.z + 191) / 84);
      }
      const { b, ids } = batches.get(key) || batch(key);
      for (let k = 0; k < 3; k++) {
        const i = index ? index[j + k] : j + k;
        let out = ids.get(i);
        if (out === undefined) {
          out = b.positions.length / 3;
          ids.set(i, out);
          p.fromBufferAttribute(position, i).applyMatrix4(m);
          n.fromBufferAttribute(normal, i).applyMatrix3(rotation).normalize();
          c.copy(tint);
          if (color) {
            c.r *= color.getX(i);
            c.g *= color.getY(i);
            c.b *= color.getZ(i);
          }
          b.positions.push(p.x - origin[0], p.y - origin[1], p.z - origin[2]);
          b.normals.push(n.x, n.y, n.z);
          b.colors.push(c.r, c.g, c.b, 1);
          if (tile) {
            const top = Math.abs(n.y) > 0.6;
            b.uv.push((top || Math.abs(n.z) > 0.6 ? p.x : p.z) / tile, (top ? -p.z : p.y) / tile);
          } else b.uv.push(uv?.getX(i) ?? 0, uv?.getY(i) ?? 0);
        }
        b.indices.push(out);
      }
    }
  }
  function finish() {
    return [...groups.values()]
      .filter((b) => b.indices.length)
      .map((b) => {
        for (const key of ['positions', 'normals', 'uv', 'colors', 'indices']) {
          const Type = key === 'indices' ? Uint32Array : Float32Array;
          b[key] = integral
            ? b[key].finish(key === 'indices' && b.positions.length / 3 <= 65535)
            : Type.from(b[key]);
        }
        return b;
      });
  }
  return { add, finish };
}

function cityLayers(city, ground, add, enhanced, pilot, yards) {
  const a = city.arrays;
  for (const kind of ['wall', 'roof', 'sidewalk', 'curb', 'road', 'road_concrete', 'mark']) {
    if ((pilot && kind === 'wall') || (kind === 'mark' && city.tiles)) continue;
    const g = new T.BufferGeometry();
    const src = kind === 'road_concrete' ? 'road' : kind;
    const pos = new T.BufferAttribute(a[src + '_pos'].slice(), 3);
    g.setAttribute('position', pos);
    let index = a[kind + '_idx'];
    if (pilot && kind === 'roof' && city.moreAccess)
      index = index.filter((_, i) => !city.moreAccess.roofs.has(i - (i % 3)));
    if (index)
      g.setIndex(
        new T.BufferAttribute(['curb', 'wall', 'roof'].includes(kind) ? index : faceUp(pos.array, index), 1)
      );
    if (kind === 'wall' || kind === 'mark') {
      const color = new T.Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
      g.setAttribute('color', color);
      for (let i = 0; i < pos.count; i++) {
        if (kind === 'mark') {
          if (a.mark_col[i]) color.setXYZ(i, 0.88, 0.62, 0.12);
          else color.setXYZ(i, 0.86, 0.86, 0.84);
          pos.setZ(i, pos.getZ(i) + 0.008);
        } else {
          const b = city.buildings[a.wall_bld[i]];
          color.setXYZ(i, b[6] ?? 0.75, b[7] ?? 0.7, b[8] ?? 0.64);
          if (pos.getZ(i) < b[0] + 0.05) pos.setZ(i, b[0] - 1.5);
        }
      }
    }
    g.rotateX(-Math.PI / 2).computeVertexNormals();
    if (enhanced && kind === 'wall') {
      // Match the facade material table used by the game. Preserve the
      // original per-building tint and never infer windows on party walls.
      const byFinish = new Map();
      const uv = new T.BufferAttribute(new Float32Array(pos.count * 2), 2);
      g.setAttribute('uv', uv);
      for (let i = 0; i < pos.count; i += 3) {
        const b = city.buildings[a.wall_bld[i]];
        const finish = b[4] === 3 ? 'tower' : ['plaster', 'brick', 'wall', 'wall'][b[5]] || 'wall';
        if (finish === 'tower')
          for (let j = i; j < i + 3; j++) uv.setXY(j, a.wall_u[j] / 6, pos.getY(j) / (b[9] || 3));
        if (!byFinish.has(finish)) byFinish.set(finish, []);
        byFinish.get(finish).push(i, i + 1, i + 2);
      }
      for (const [finish, index] of byFinish) {
        const bands = finish === 'tower';
        add(
          finish,
          g.setIndex(index),
          id,
          white,
          bands ? towerBands() : null,
          165,
          bands ? 0 : finish === 'brick' ? 2.7 : 3
        );
      }
      continue;
    }
    if (pilot?.integral && kind === 'curb' && city.rambla?.walk) {
      // Select the same granite curb faces as WebGL without tinting the
      // opposite sidewalk or splitting the entire district into flat faces.
      for (const [name, part] of promenade(g, city.rambla, [0, 0], a.curb_pos))
        add(kind, part, id, name === 'promenade' ? new T.Color(0.95, 0.62, 0.55) : white);
      continue;
    }
    if (pilot?.integral && kind === 'sidewalk' && city.rambla?.walk) {
      for (const [name, part] of promenade(g, city.rambla, pilot.pathRange))
        add(name, part, id, white, null, 0, name === 'sidewalk' ? 1.85 : 0);
      continue;
    }
    add(
      kind,
      g,
      id,
      white,
      null,
      pilot ? (kind === 'roof' ? 280 : 240) : kind === 'wall' || kind === 'roof' ? 165 : 104,
      kind === 'sidewalk' ? 1.85 : 3
    );
  }
  const { nx, ny, cell, sink } = city.grid;
  const plane = new T.PlaneGeometry((nx - 1) * cell, (ny - 1) * cell, nx - 1, ny - 1).rotateX(-Math.PI / 2);
  const pos = plane.attributes.position;
  for (let i = 0; i < pos.count; i++)
    pos.setY(i, ground.height[i] - (ground.flags[i] & 1 ? sink : 0) - 0.015);
  if (pilot?.integral) return coastalTerrain(plane, ground, add, city.rambla?.edge, yards);
  plane.computeVertexNormals();
  add('ground', plane, id, white, null, pilot ? 248 : 120, 1.85);
}

export function survey(parts, add, enhanced, pilot) {
  if (enhanced) retail(parts, add);
  let counter = 0;
  const m = new T.Matrix4(),
    tint = new T.Color();
  for (const mesh of parts) {
    if (!mesh.isMesh || mesh.userData.shadowOnly) continue;
    const g = mesh.geometry,
      mat = mesh.material;
    if (!g.attributes.normal) g.computeVertexNormals();
    const map = mat.map?.image;
    const label = mesh.name;
    if (enhanced && (label === 'Grido disc' || label === 'Grido arm')) continue;
    if (mesh.userData.instanceLOD?.near === false) continue;
    const atlas = map instanceof HTMLCanvasElement;
    const tree = label === 'tree-crowns' || (enhanced && mat.alphaTest > 0 && !!map);
    if (label === 'Solano shop glazing') {
      if (pilot?.integral) pilot.shopOpenings = mesh.userData.shopOpenings;
      if (enhanced) shopLayers(mesh.userData.shopOpenings, add);
      const windows = displayBays(mesh.userData.shopOpenings);
      const indices = [[], []];
      for (const i of g.index.array) indices[+windows[i >> 2]].push(i);
      const pane = g.clone();
      add('store', pane.setIndex(indices[0]), mesh.matrix, mat.color, null, 85);
      add('display', pane.setIndex(indices[1]), mesh.matrix, white, displayAtlas().image, 85);
      continue;
    }
    const category =
      mesh.userData.surface ??
      (pilot?.integral && label === 'Diamantis verge'
        ? 'verge'
        : pilot?.integral && label === 'Solano murals'
          ? 'mural'
          : atlas
            ? 'atlas' + counter++
            : label === 'Farmashop columns'
              ? 'columns'
              : g.attributes.exposedGlass
                ? 'window'
                : mat.transparent && mat.opacity < 0.6
                  ? 'window'
                  : mat.metalness > 0.25
                    ? 'metal'
                    : 'paint');
    if (!mesh.isInstancedMesh) {
      add(
        category,
        g,
        mesh.matrix,
        mat.color || white,
        atlas || category === 'median' ? map : null,
        pilot ? 218 : 85
      );
      continue;
    }
    // Three applies aRow inside onBeforeCompile. Bake that selection into
    // the batch, preserving the frame UVs and the plate's reverse side.
    const rows = pilot?.integral && label === 'street-name-plates' ? g.attributes.aRow : null;
    const atlasRows = rows ? new Set(rows.array).size : 0;
    const plate = rows ? g.clone() : null;
    const panel = pilot?.integral && g.attributes.finishData ? g.clone() : null;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      const [x, , z] = m.elements.slice(12, 15);
      if (!pilot?.integral && !inside(x, z, pilot ? 212 : 64)) continue;
      tint.copy(mat.color || white);
      if (mesh.instanceColor) mesh.getColorAt(i, tint);
      const finish = g.attributes.finishData?.getX(i);
      if (panel) {
        add(panelUV(panel, m, i, g.attributes.uv) ?? category, shelterTint(panel, m, i), m, tint);
        continue;
      }
      if (pilot?.integral && g.attributes.roomLight) {
        const glow = g.attributes.roomLight.getX(i);
        const surface = g.attributes.exposedGlass.getX(i)
          ? 'balcony-rail'
          : glow > 0.92
            ? 'cool-room'
            : glow > 0
              ? 'warm-room'
              : 'window';
        add(surface, g, m, tint);
        continue;
      }
      const kind = tree
        ? 'leaves' + counter
        : label === 'tree-trunks'
          ? 'bark'
          : finish === 1
            ? 'plaster'
            : finish === 2
              ? 'brick'
              : finish === 4
                ? 'metal'
                : category;
      const scale = kind === 'brick' ? 2.7 : kind === 'plaster' ? 1.8 : 0;
      if (plate) {
        const uv = g.attributes.uv,
          row = rows.getX(i);
        for (let v = 0; v < uv.count; v++)
          plate.attributes.uv.setY(v, 1 - (row + 0.985 - 0.97 * uv.getY(v)) / atlasRows);
      }
      add(kind, plate ?? g, m, tint, tree || atlas || kind === 'bark' ? map : null, 0, scale);
    }
    if (tree) counter++;
  }
}
// Equivalent to the fleet's tyre and underbody contact mask. Bake once
// onto the same metric quad, so neither backend needs a custom shader.
function contactMask({ contact, axles }) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d'),
    image = ctx.createImageData(256, 128);
  const { width, height } = contact.parameters;
  const fade = (d) => 1 - T.MathUtils.smoothstep(d, 0, 1);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 256; x++) {
      const u = Math.abs((x + 0.5) / 128 - 1),
        v = Math.abs((y + 0.5) / 64 - 1);
      const dx = ((u * width) / 2 - axles[0]) / 0.35,
        dz = ((v * height) / 2 - axles[1]) / 0.24;
      const body = 0.68 * fade((u - 0.5) * 2) * fade((v - 0.52) / 0.48);
      image.data[4 * (256 * y + x) + 3] = 255 * (body + (0.95 - body) * fade(dx * dx + dz * dz));
    }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

async function car(add, ground, enhanced, pilot) {
  const shape = vehicleShape(pilot?.vehicle);
  const bytes = await assetBytes('./models/buceo/' + shape + '-player.glb');
  const model = playerModel(bytes, shape, !!pilot);
  const [dx, , dz] = roadPoint(2, 1.65, 0);
  const x = origin[0] + dx,
    y = -origin[2] - dz;
  const { pitch, roll, z } = wheelPose(ground, x, y, 0.559, model.axles);
  const m = new T.Matrix4()
    .makeRotationFromEuler(new T.Euler(roll, 0.559, pitch, 'YZX'))
    .setPosition(x, z, -y);
  const down = new T.Vector3(0, -1, 0).transformDirection(m).toArray();
  if (pilot) {
    // Keep the car in model space. Its parent and four hubs move independently.
    m.makeTranslation(...origin);
    add('wheel', model.running.wheel, m);
    pilot.start = { shape, x, y, heading: 0.559, axles: model.axles, radius: model.running.radius };
  }
  for (const key of ['paint', 'body', 'front', 'rear', 'glass']) add('car-' + key, model[key], m);
  add('contact', model.contact, m, white, contactMask(model));
  if (enhanced) sedan(model, add, m, !!pilot, shape);
  const atlas = {};
  preparePlates(atlas);
  const uv = model.plate.attributes.uv;
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, (0.018 + 0.964 * uv.getX(i)) / 8, (15.018 + 0.964 * uv.getY(i)) / 16);
  add('car-plate', model.plate, m, white, atlas.map.image);
  return { center: [dx, z - origin[1], dz], down };
}

export async function district(enhanced = false, pilot = null) {
  const read = async (name, json = true) => {
    const response = await fetch('./assets/' + name);
    if (!response.ok) throw Error(name);
    return json ? response.json() : response.text();
  };
  const legacy = () =>
    Promise.all([read('city.json'), read('city.b64.txt', false)]).then(([m, r]) => decodeCity(m, r));
  const [city, props, tree] = await Promise.all([
    pilot?.integral && typeof DecompressionStream !== 'undefined' ? loadCore() : legacy(),
    read('props.json'),
    treeTextures(),
  ]);
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  const details = solanoDetails(city, ground);
  flattenSetbacks(city, ground);
  gradeVerge(details, ground);
  const integral = !!pilot?.integral;
  const { add, finish } = batcher(!!pilot, integral);
  const coast = [];
  if (integral) {
    city.rambla = props.rambla;
    const start = city.arrays.sidewalk_pos.length / 3;
    coast.push(
      ...beachAccess(city, ground),
      ...buildRamblaWall(city.rambla, ground),
      ...buildParador(ground)
    );
    pilot.pathRange = [start, city.arrays.sidewalk_pos.length / 3];
    city.coastBodies = coastBodies(coast);
    pilot.palms = riveraPalms(details, ground, props.palms);
    const surveyed = await mappedFronts(city, ground, details, props, add);
    pilot.facades = pilot.neighborhood(city, ground, details, add, Infinity, true);
    Object.assign(pilot.facades, surveyed);
  } else if (pilot) pilot.facades = pilot.neighborhood(city, ground, details, add, 280);
  cityLayers(
    solanoWalk(city, ground),
    ground,
    add,
    enhanced,
    pilot,
    integral ? await parcelColors(ground, pilot) : null
  );
  const signals = new TrafficLights(props.lights, city.arrays, ground);
  signals.update(0);
  const trees = buildTrees(
    pruneTrees(props.trees, signals.items),
    props.species,
    { ...tree, terminal: true },
    'summer'
  );
  const buildings = integral ? buildingLayers(city, ground, details) : null;
  if (buildings) Object.assign(pilot.facades, buildings.stats);
  const context = enhanced
    ? [
        ...(buildings?.parts ??
          buildBalconies(city, verdiWalls(details)).children.filter((m) => m.isInstancedMesh)),
        ...(integral ? coast : buildPalms(riveraPalms(details, ground, props.palms))),
      ]
    : [];
  const streets = integral ? streetLayers(props, ground) : null;
  if (streets) Object.assign(pilot.facades, streets.stats);
  const parts = [
    ...details,
    ...signals.meshes,
    ...buildLamps(props.lamps, ground).meshes,
    ...(streets?.parts ?? buildFurniture(props.furniture)),
    ...trees,
    ...context,
  ];
  if (pilot) {
    Object.assign(pilot, { city, ground, props, signals, instances: [] });
    if (integral) pilot.streetMask = streetMask(city, ground, props, parts);
    if (integral) {
      pilot.instances.push(pilot.grass.mesh);
      if (city.hedgeSprays) pilot.instances.push(city.hedgeSprays);
    }
    if (integral) pilot.instances.push(...buildContainers(props.containers));
    for (const mesh of parts) {
      if (mesh.name.startsWith('More Buceo ') || trees.includes(mesh)) pilot.instances.push(mesh);
    }
  }
  survey(
    pilot ? parts.filter((m) => !signals.lamps.includes(m) && !pilot.instances.includes(m)) : parts,
    add,
    enhanced,
    pilot
  );
  const links = buildCables(props.cables).geometry.attributes.position;
  const rod = new T.CylinderGeometry(0.017, 0.017, 1, 5);
  const u = new T.Vector3(0, 1, 0);
  for (let i = 0; i < links.count; i += 2) {
    if (!integral && !inside(links.getX(i), links.getZ(i), pilot ? 199 : 58)) continue;
    const a = new T.Vector3().fromBufferAttribute(links, i),
      b = new T.Vector3().fromBufferAttribute(links, i + 1);
    const len = a.distanceTo(b);
    const q = new T.Quaternion().setFromUnitVectors(u, b.clone().sub(a).normalize());
    add('wire', rod, new T.Matrix4().compose(a.lerp(b, 0.5), q, new T.Vector3(1, len, 1)));
  }
  const vehicle = pilot ? batcher() : { add };
  const { center, down } = await car(vehicle.add, ground, enhanced, pilot);
  if (pilot?.integral) distantCity(city, ground, add);
  const dome = new T.SphereGeometry(pilot?.integral ? 810 : 275, 64, 32);
  add('sky', dome, new T.Matrix4().makeTranslation(...origin), white, clouds(integral));
  const groups = finish();
  if (city.tiles)
    for (const kind of ['roof', 'mark']) {
      if (!groups.some((g) => g.kind === kind)) groups.push({ kind, remoteOnly: true, indices: [] });
    }
  if (pilot) for (const g of vehicle.finish()) groups.push({ ...g, player: true });
  return { groups, center, down, pilot };
}
