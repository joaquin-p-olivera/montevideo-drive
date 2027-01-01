import { loadWalkKit, replaceWalk, walkUV, walkSites } from '../rivera-lab/walk-kit.js';
import { pavementShade } from './solano-skin.js';
import { postWidth } from './trim-coverage.js';
import { wireRibbon } from './wire-coverage.js';
import { blockTrees, blockContainers } from './rivera-block.js';
import { approachPaint } from './pereyra-paint.js';
import { pereyraIsland, approachDetails } from './pereyra-island.js';
import { parkPaving, pereyraTiles } from './park-paving.js';
import { installDisplay, displayImage } from './facade-atlas.js';
import { canopyAccess, surveyPavement } from './street-surface.js';
import { streetMask } from './exposure.js';
import { parcelColors, yardPhoto } from './yards.js';
import { verdiBand, stonePixels, verdiReturns } from './verdi-material.js';
import { aggregatePixels } from './street-masonry.js';
import { panelUV, shelterTint } from './survey-finish.js';
import { promenade } from './promenade.js';
import { loadCore } from './sectors.js';
import { loadPanels, mappedFronts } from './mapped-fronts.js';
import { vehicleShape } from './vehicles.js';
import { coastalTerrain, coastBodies } from './terrain.js';
import { beachAccess } from '../beach.js';
import { buildParador, buildRamblaWall } from '../rambla.js';
import { bedPaving, fitRiveraWalk, retail, retailPaving, shopLayers, towerBands } from './fronts.js';
import { sedan } from './sedan.js';
// CPU adapter for the current survey. No renderer is created here. Both
// backends receive the same right-handed, metre-based triangle streams.
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { loadCorridor } from '../world/rivera-corridor.mjs';
import { channel, triangles } from './surface-data.js';
import { groundGrid, smooth } from './terrain.js';
import { cylinder, dome, segmentMatrix } from './primitives.js';
import { vehicleRotation } from './blocks.js';
import { assetBytes } from './asset-streams.js';
import { decodeCity, Ground } from '../data.js';
import { palmInstances } from '../palm-instances.js';
import { gradeVerge, solanoDetails, riveraPalms, verdiWalls } from '../solano.js';
import { solanoWalk } from '../solano-walk.js';
import { flattenSetbacks } from '../ground-repair.js';
import { roadSampler, wheelPose } from '../wheel-contact.js';
import { playerModel } from './vehicle-streams.js';
import { buildCables, buildFurniture } from '../furniture.js';
import { TrafficLights } from '../traffic.js';
import { buildContainers, buildLamps, treeInstances, pruneTrees } from '../prop-instances.js';
import { buildingLayers, streetLayers } from './streetscape.js';
import { distantCity } from './horizon.js';
import { clouds } from './clouds.js';
import { riveraSky } from './rivera-sky.js';
import { faceUp } from '../street-projection.mjs';
import { buildBalconies } from '../balcony-instances.js';
import { preparePlates } from '../car-finishes.js';
import { containerSites } from '../rivera-lab/container-sites.js';
import { fitStreetProps, fitSupports } from '../rivera-lab/support-sites.js';
import { streetIndex } from '../rivera-lab/supports.js';
import { displayAtlas, displayBays } from '../rivera-lab/display.js';
import { treeTextures } from '../tree-textures.js';

const inside = (x, z, r) => (x + 108) ** 2 + (z + 191) ** 2 < r * r;
const origin = [-116, 15, -188];
export function roadPoint(u, v, h) {
  // Along and across Rivera. Positive v points to the shop side.
  return [u * Math.cos(0.559) + v * Math.sin(0.559), h, -u * Math.sin(0.559) + v * Math.cos(0.559)];
}

const id = Matrix.Identity(),
  white = { r: 1, g: 1, b: 1 };
const p = new Vector3(),
  n = new Vector3(),
  c = {};
const world = new Matrix(),
  rotation = new Matrix();
function locate(attr, i) {
  Vector3.TransformCoordinatesFromFloatsToRef(attr.getX(i), attr.getY(i), attr.getZ(i), world, p);
}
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

function batcher(tiled = false, integral = false, stablePlay = false, walkKit = null) {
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

    Matrix.FromArrayToRef(m.elements ?? m.m, 0, world);
    world.toNormalMatrix(rotation);
    // Preserve the post footprint before transforming and batching the
    // surveyed boxes. Metal is opaque, so its vertex alpha is available.
    const trim = stablePlay && kind === 'metal';
    const width = trim && g.attributes.finishData ? postWidth(world.m) : 1;
    const upright = trim && g.userData?.uprights;
    const bar = upright ? postWidth(world.m, upright.width, upright.depth) : 1;
    // Surveyed shop shells also carry their own flat caps. Split only
    // broad upward box faces, preserving all four walls and the soffit.
    if (
      integral &&
      index?.length === 36 &&
      !map &&
      ['paint', 'plaster', 'brick', 'lime', 'plinth'].includes(kind) &&
      Math.abs(world.m[0] * world.m[10] - world.m[2] * world.m[8]) > 9 &&
      world.m[5] > 0 &&
      Math.abs(world.m[1]) + Math.abs(world.m[9]) < 0.001
    ) {
      const cap = index.filter((i) => normal.getY(i) > 0.999);
      if (cap.length === 6) {
        const part = (array) => ({ attributes: g.attributes, index: { array } });
        add('roof', part(cap), m, white, null, 0, 3);
        add(kind, part(index.filter((i) => normal.getY(i) <= 0.999)), m, tint, map, r, tile);
        return;
      }
    }
    for (let j = 0; j < count; j += 3) {
      const first = index ? index[j] : j;
      if (!integral && r && !inside(position.getX(first), position.getZ(first), r)) continue;
      let key = kind;
      if (split) {
        locate(position, first);
        key += ':' + Math.round((p.x + 108) / 84) + ':' + Math.round((p.z + 191) / 84);
      }
      const { b, ids } = batches.get(key) || batch(key);
      for (let k = 0; k < 3; k++) {
        const i = index ? index[j + k] : j + k;
        let out = ids.get(i);
        if (out === undefined) {
          out = b.positions.length / 3;
          ids.set(i, out);
          locate(position, i);
          Vector3.TransformNormalFromFloatsToRef(normal.getX(i), normal.getY(i), normal.getZ(i), rotation, n);
          n.normalize();
          c.r = tint.r;
          c.g = tint.g;
          c.b = tint.b;
          if (color) {
            c.r *= color.getX(i);
            c.g *= color.getY(i);
            c.b *= color.getZ(i);
          }
          b.positions.push(p.x - origin[0], p.y - origin[1], p.z - origin[2]);
          b.normals.push(n.x, n.y, n.z);
          b.colors.push(c.r, c.g, c.b, upright && i >= upright.first ? bar : width);
          if (walkKit && kind === 'sidewalk') b.uv.push(...walkUV(p.x, p.z));
          else if (tile) {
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

function districtPlane(city, ground) {
  const { nx, ny, cell, sink } = city.grid;

  return groundGrid(
    (nx - 1) * cell,
    (ny - 1) * cell,
    nx,
    ny,
    (i) => ground.height[i] - (ground.flags[i] & 1 ? sink : 0) - 0.015
  );
}

function cityLayers(city, ground, add, enhanced, pilot, walkKit) {
  const a = city.corridor
    ? { ...city.arrays, ...city.corridor.roads }
    : pilot?.integral && !city.tiles
      ? approachPaint(city.arrays)
      : city.arrays;
  for (const kind of ['wall', 'roof', 'sidewalk', 'curb', 'road', 'road_concrete', 'mark']) {
    if ((pilot && kind === 'wall') || (kind === 'mark' && city.tiles)) continue;

    const src = kind === 'road_concrete' ? 'road' : kind;
    const pos = channel(a[src + '_pos'].slice(), 3);
    if (pilot?.volume && kind === 'sidewalk') fitRiveraWalk(pos);
    let color;
    let index = a[kind + '_idx'];
    if (pilot && kind === 'roof' && city.moreAccess)
      index = index.filter((_, i) => !city.moreAccess.roofs.has(i - (i % 3)));
    if (index && !['curb', 'wall', 'roof'].includes(kind)) index = faceUp(pos.array, index);
    if (kind === 'wall' || kind === 'mark') {
      color = channel(new Float32Array(pos.count * 3), 3);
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
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i), pos.getZ(i), -pos.getY(i));
    const g = triangles(pos.array, index, color?.array);

    if (enhanced && kind === 'wall') {
      // Match the facade material table used by the game. Preserve the
      // original per-building tint and never infer windows on party walls.
      const byFinish = new Map();
      const uv = channel(new Float32Array(pos.count * 2), 2);
      g.attributes.uv = uv;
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
          { ...g, index: channel(Uint32Array.from(index), 1) },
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
        add(kind, part, id, name === 'promenade' ? { r: 0.95, g: 0.62, b: 0.55 } : white);
      continue;
    }
    if (pilot?.integral && kind === 'sidewalk' && city.rambla?.walk) {
      for (const [name, part] of promenade(g, city.rambla, pilot.pathRange)) {
        if (name === 'sidewalk') {
          if (pilot.frontage) {
            const paving = retailPaving(part, add);
            if (paving) bedPaving(city.plane, city.grid, paving);
          }
          pereyraTiles(part, add);
          if (walkKit && !city.corridor)
            for (const site of walkSites) {
              const cut = replaceWalk(part, walkKit, site);
              if (!cut) continue;
              bedPaving(city.plane, city.grid, cut.insert);
              add('sidewalk', cut.border, id, white, null, 0, 1.85);
              add('sidewalk', cut.insert, id, white, null, 0, 1.85);
            }
        }
        add(name, part, id, white, null, 0, name === 'sidewalk' ? 1.85 : 0);
      }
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
  const { plane } = city;
  if (pilot?.integral) return coastalTerrain(plane, ground, add, city.rambla?.edge);
  add(
    'ground',
    triangles(plane.attributes.position.array, plane.index.array),
    id,
    white,
    null,
    pilot ? 248 : 120,
    1.85
  );
}

export function survey(parts, add, enhanced, pilot) {
  if (enhanced) retail(parts, add, pilot ?? {});
  let counter = 0;
  const tint = {};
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
      if (enhanced) shopLayers(mesh.userData.shopOpenings, add, pilot?.riveraTrial);
      const windows = displayBays(mesh.userData.shopOpenings);
      const indices = [[], []];
      // Keep the transparent exterior pane but omit the old opaque room
      // proxy for openings with a physical interior.
      for (const i of g.index.array) {
        if (!mesh.userData.shopOpenings[i >> 2].recessed) indices[+windows[i >> 2]].push(i);
      }
      const pane = g.clone();
      add('store', pane.setIndex(indices[0]), mesh.matrix, mat.color, null, 85);
      if (indices[1].length)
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
    // Bake the aRow atlas selection into
    // the batch, preserving the frame UVs and the plate's reverse side.
    const rows = pilot?.integral && label === 'street-name-plates' ? g.attributes.aRow : null;
    const atlasRows = rows ? new Set(rows.array).size : 0;
    const plate = rows ? g.clone() : null;
    const panel = pilot?.integral && g.attributes.finishData ? g.clone() : null;
    for (let i = 0; i < mesh.count; i++) {
      const m = { elements: mesh.instanceMatrix.array.subarray(16 * i, 16 * i + 16) };
      const x = m.elements[12],
        z = m.elements[14];
      if (!pilot?.integral && !inside(x, z, pilot ? 212 : 64)) continue;
      const rgb = mesh.instanceColor;
      const base = mat.color ?? white;
      tint.r = rgb ? rgb.getX(i) : base.r;
      tint.g = rgb ? rgb.getY(i) : base.g;
      tint.b = rgb ? rgb.getZ(i) : base.b;
      const finish = g.attributes.finishData?.getX(i);
      if (panel) {
        add(
          panelUV(panel, m, i, g.attributes.uv) ?? category,
          shelterTint(panel, m, i, pilot.districtStudy),
          m,
          tint
        );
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
  const fade = (d) => 1 - smooth(d);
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

function playerBytes(pilot) {
  return assetBytes('./models/buceo/' + vehicleShape(pilot?.vehicle) + '-player.glb');
}

export async function playerGeometry(add, ground, enhanced, pilot, bytes) {
  const shape = vehicleShape(pilot?.vehicle);
  bytes ??= await playerBytes(pilot);
  const model = playerModel(bytes, shape, !!pilot);
  const [dx, , dz] = roadPoint(2, 1.65, 0);
  const x = origin[0] + dx,
    y = -origin[2] - dz;
  const { pitch, roll, z } = wheelPose(ground, x, y, 0.559, model.axles);

  const q = vehicleRotation(Quaternion.Identity(), roll, 0.559, pitch);
  const worldPose = Matrix.Compose(Vector3.One(), q, new Vector3(x, z, -y));
  const down = Vector3.TransformNormal(Vector3.Down(), worldPose).normalize().asArray();
  const m = pilot ? Matrix.Translation(...origin) : worldPose;
  // Detailed Play installs the GT before the first render. assembleHero
  // keeps only contact and plate. Traffic still uses the decoded sedan.
  const concept =
    pilot?.integral && pilot.stablePlay && pilot.riveraTrial && pilot.riveraDetail && pilot.vehicle === 'gt';
  if (pilot) {
    if (pilot.integral) pilot.detailBody = model;
    if (!concept) add('wheel', model.running.wheel, m);
    pilot.start = {
      shape,
      model: pilot.vehicle,
      x,
      y,
      heading: 0.559,
      axles: model.axles,
      radius: model.running.radius,
    };
  }
  if (!concept) {
    for (const key of ['paint', 'body', 'front', 'rear', 'glass']) add('car-' + key, model[key], m);
    for (const wheel of model.fixedWheels ?? []) add('car-body', wheel, m);
  }
  add('contact', model.contact, m, white, contactMask(model));
  if (enhanced && !concept) sedan(model, add, m, !!pilot, shape);
  const atlas = {};
  preparePlates(atlas);
  if (pilot?.riveraTrial && pilot.vehicle === 'gt') {
    // Fit the two local plates to the concept bumpers, keeping their atlas UVs.
    const plate = model.plate.attributes.position;
    for (let i = 0; i < plate.count; i++) {
      const rear = plate.getX(i) < 0;
      plate.setXYZ(i, rear ? -1.888 : 2.168, plate.getY(i) - (rear ? 0.167 : 0.124), plate.getZ(i));
    }
  }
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
  const [city, props, tree, walkKit] = await Promise.all([
    pilot?.integral && typeof DecompressionStream !== 'undefined' ? loadCore() : legacy(),
    read('props.json'),
    treeTextures(),
    pilot?.stablePlay && pilot.riveraBlock ? loadWalkKit() : null,
  ]);
  // Leave the common grid first in the network queue. Once it arrives
  // these sources can transfer while we build roads and frontages. Hold
  // them only for this district and decode the photos at their use sites.
  const early = pilot?.integral && pilot.stablePlay && pilot.solano === undefined;
  const panels = early ? loadPanels() : undefined;
  const photo = early ? yardPhoto() : undefined;
  props.containers = containerSites(props.containers);
  fitStreetProps(props);
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  if (pilot?.integral && pilot.stablePlay && city.tiles)
    city.corridor = await loadCorridor(city, globalThis.location?.search);
  const details = solanoDetails(
    city,
    ground,
    undefined,
    undefined,
    pilot?.frontage || pilot?.solano,
    pilot?.riveraBlock || pilot?.solano,
    pilot?.streetStudy || pilot?.solano,
    pilot?.storefront,
    pilot?.blockSites,
    enhanced && !!pilot?.integral
  );
  flattenSetbacks(city, ground);
  gradeVerge(details, ground);
  const integral = !!pilot?.integral;
  const { add, finish } = batcher(!!pilot, integral, pilot?.stablePlay, walkKit);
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
    pilot.palms = fitSupports('palm', riveraPalms(details, ground, props.palms));
    const surveyed = await mappedFronts(city, ground, details, props, add, panels);
    pilot.facades = pilot.neighborhood(
      city,
      ground,
      details,
      add,
      Infinity,
      true,
      pilot.streetStudy,
      pilot.volume,
      pilot.riveraDetail,
      pilot.deepFronts || pilot.solano,
      pilot.solano
    );
    Object.assign(pilot.facades, surveyed);
    if (pilot.districtStudy) {
      pilot.facades.verdiBand = verdiBand(city, add);
      pilot.facades.verdiReturns = verdiReturns(city, ground, add, pilot.facades.bocattiReturn);
      pilot.stonePhoto = await stonePixels();
      if (pilot.streetStudy) {
        try {
          pilot.aggregatePhoto = await aggregatePixels();
        } catch (error) {
          console.warn('Using the district render finish', error);
          pilot.missingMasonry = true;
        }
      }
    }
  } else if (pilot) pilot.facades = pilot.neighborhood(city, ground, details, add, 280);
  const shelves = early ? displayImage() : undefined;
  let body;
  if (integral) {
    [body] = await Promise.all([early ? playerBytes(pilot) : undefined, parcelColors(ground, pilot, photo)]);
  }
  cityLayers(
    { ...solanoWalk(city, ground), plane: districtPlane(city, ground) },
    ground,
    add,
    enhanced,
    pilot,
    walkKit
  );
  if (integral) {
    parkPaving(ground, add);
    pereyraIsland(ground, add);
    approachDetails(ground, add);
  }
  const signals = new TrafficLights(props.lights, city.arrays, ground);
  signals.update(0);
  const stands = fitSupports('tree', pruneTrees(props.trees, signals.items));
  if (integral) city.streetIndex = streetIndex(props, stands, pilot.palms, signals.items);
  // The Rivera inventory suppresses the original ash trees at fitted sites.
  if (pilot?.riveraDetail) {
    blockTrees(stands, pilot.blockSites);
    pilot.riveraStands = stands;
  }
  const trees = treeInstances(stands, props.species, { ...tree, terminal: true }, 'summer');
  const buildings = integral ? buildingLayers(city, ground, details) : null;
  if (buildings) Object.assign(pilot.facades, buildings.stats);
  const context = enhanced
    ? [
        ...(buildings?.parts ??
          buildBalconies(city, verdiWalls(details)).children.filter((m) => m.isInstancedMesh)),
        ...(integral ? coast : palmInstances(fitSupports('palm', riveraPalms(details, ground, props.palms)))),
      ]
    : [];
  const streets = integral ? streetLayers(props, ground, pilot.blockSites) : null;
  if (streets) Object.assign(pilot.facades, streets.stats);
  const parts = [
    ...details,
    ...signals.meshes,
    ...buildLamps(props.lamps, ground, pilot?.streetStudy).meshes,
    ...(streets?.parts ?? buildFurniture(props.furniture)),
    ...trees,
    ...context,
  ];
  if (pilot) {
    Object.assign(pilot, { city, ground, props, signals, instances: [] });
    if (integral) {
      pilot.streetMask = streetMask(city, ground, props, parts, pilot.blockSites);
      if (pilot.streetStudy) {
        try {
          canopyAccess(pilot.streetMask, city.size, stands);
          await surveyPavement(pilot.streetMask);
        } catch (error) {
          console.warn('Using the district pavement mask', error);
          pilot.missingPavement = true;
        }
      }
    }
    if (integral) {
      pilot.instances.push(pilot.grass.mesh);
      if (city.hedgeSprays) pilot.instances.push(city.hedgeSprays);
    }
    if (integral)
      pilot.instances.push(...buildContainers(blockContainers(props.containers, pilot.blockSites)));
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
  const rod = pilot?.coveredWires ? wireRibbon() : cylinder(0.017, 1, 5);
  for (let i = 0; i < links.count; i += 2) {
    if (!integral && !inside(links.getX(i), links.getZ(i), pilot ? 199 : 58)) continue;
    const a = Vector3.FromArray(links.array, i * 3),
      b = Vector3.FromArray(links.array, (i + 1) * 3);
    add('wire', rod, segmentMatrix(a, b));
  }
  const vehicle = pilot ? batcher() : { add };
  const { center, down } = await playerGeometry(vehicle.add, ground, enhanced, pilot, body);
  if (pilot?.integral) distantCity(city, ground, add, pilot.volume);
  add(
    'sky',
    dome(pilot?.integral ? 810 : 275),
    Matrix.Translation(...origin),
    white,
    pilot?.riveraTrial ? await riveraSky() : clouds(integral)
  );
  const groups = finish();
  if (pilot?.solano) pavementShade(groups, ground);
  if (integral) await installDisplay(groups, pilot?.riveraTrial, pilot?.volume, shelves);
  if (city.tiles)
    for (const kind of ['roof', 'mark']) {
      if (!groups.some((g) => g.kind === kind)) groups.push({ kind, remoteOnly: true, indices: [] });
    }
  if (pilot) for (const g of vehicle.finish()) groups.push({ ...g, player: true });
  return { groups, center, down, pilot };
}
