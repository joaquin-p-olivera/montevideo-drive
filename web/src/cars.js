import * as Geo from './geometry/index.js';
import { distantCar } from './distant-cars.js';
import { loadCoachwork } from './coachwork.js';
import { RollingWheels } from './rolling-wheels.js';
// Car models (original by default, Kenney CC0 with ?kenney) split into instanced material groups.
import { preparePlates, contactShade } from './car-finishes.js';
import { buildCarModel } from './carmodels.js';

export const CAR_MODELS = ['sedan', 'suv', 'van', 'truck', 'taxi', 'hatch', 'wagon'];
export const CAR_COLORS = [0xe9e9e6, 0xb4b7ba, 0x16181b, 0x4b4e53, 0x9e1b1b, 0x1d3f75, 0xc9b99a, 0x2f4a3a];
const PART_KEYS = ['paint', 'body', 'front', 'rear', 'glass', 'plate', 'contact'];

// Kenney cars face -Z, are ~2.5 units long and sit on y = 0: turn them to face +X and scale to real size.
const NORMALIZE = new Geo.Pose()
  .makeScale(1.75, 1.35, 1.2)
  .multiply(new Geo.Pose().makeRotationY(-Math.PI / 2));

function partOf(materialName) {
  if (materialName.startsWith('paint')) return 'paint';
  if (materialName === 'lightFront') return 'front';
  if (materialName === 'lightBack') return 'rear';
  return 'body';
}

function splitModel(root) {
  root.updateMatrixWorld(true);
  const parts = { paint: [], body: [], front: [], rear: [] };
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const groups = src.groups.length
      ? src.groups
      : [{ start: 0, count: src.attributes.position.count, materialIndex: 0 }];
    for (const g of groups) {
      const mat = mats[g.materialIndex] || mats[0];
      const piece = new Geo.Streams();
      for (const name of ['position', 'normal']) {
        const a = src.attributes[name];
        piece.setAttribute(
          name,
          new Geo.Attribute(a.array.slice(g.start * a.itemSize, (g.start + g.count) * a.itemSize), a.itemSize)
        );
      }
      piece.applyMatrix4(o.matrixWorld).applyMatrix4(NORMALIZE);
      // bake the material color into vertex colors so one material can draw every body part
      const c = mat.color || new Geo.Pigment(1, 1, 1);
      const isWindow = mat.name === 'window';
      const col = new Float32Array(piece.attributes.position.count * 3);
      for (let i = 0; i < col.length; i += 3) {
        col[i] = c.r;
        col[i + 1] = c.g;
        col[i + 2] = c.b;
      }
      if (isWindow) col.fill(0.03);
      piece.setAttribute('color', new Geo.Attribute(col, 3));
      parts[partOf(mat.name)].push(piece);
    }
  });
  const out = {};
  for (const k of PART_KEYS) out[k] = parts[k]?.length ? Geo.combine(parts[k]) : null;
  if (out.paint) {
    out.paint.getAttribute('color').array.fill(1);
    const joints = new Float32Array(out.paint.attributes.position.count * 3).fill(10);
    out.paint.setAttribute('doorJoints', new Geo.Attribute(joints, 3));
  }
  return out;
}

// Montevideo-like fleet built procedurally (carmodels.js); the Kenney models remain as a fallback.
const PROCEDURAL = {
  sedan: 'sedan',
  suv: 'suv',
  van: 'van',
  truck: 'pickup',
  taxi: 'hatch',
  hatch: 'hatch',
  wagon: 'wagon',
};

export async function loadCarModels(base = './models', detail = false, coachwork = null) {
  if (!location.search.includes('kenney')) {
    const models = {};
    preparePlates(carMaterials.plate);
    const shapes = coachwork ? await loadCoachwork(base, coachwork.type, coachwork.version) : {};
    for (const name of CAR_MODELS) {
      const type = PROCEDURAL[name];
      models[name] = shapes[type] ?? buildCarModel(type, true, detail);
      // Taxi and hatch share the street GLB but have independent instanced colours.
      models[name].far ??= shapes[type] ? distantCar(type, detail) : buildCarModel(type, false, detail);
    }
    if (shapes.player) Object.defineProperty(models[coachwork.type], 'player', { value: shapes.player });
    console.info('[cars] GLB shapes', Object.keys(shapes).join(', '));
    return models;
  }
  const loader = new Geo.AssetReader();
  const models = {};
  await Promise.all(
    CAR_MODELS.filter((name) => !['hatch', 'wagon'].includes(name)).map(async (name) => {
      try {
        const gltf = await loader.loadAsync(`${base}/${name}.glb`);
        models[name] = splitModel(gltf.scene);
      } catch (err) {
        console.warn('[cars] could not load', name, err);
      }
    })
  );
  console.info('[cars] models', Object.keys(models).join(', '));
  return models;
}

export const carMaterials = {
  paint: new Geo.Finish({
    vertexColors: true,
    roughness: 0.255,
    metalness: 0.38,
    clearcoat: 0.96,
    clearcoatRoughness: 0.085,
  }),
  glass: new Geo.Finish({
    color: 0x1d2c37,
    vertexColors: true,
    roughness: 0.145,
    metalness: 0.29,
  }),
  contact: contactShade(),
  plate: new Geo.Finish({ roughness: 0.45 }),
  body: new Geo.Finish({ vertexColors: true, roughness: 0.6, metalness: 0.15 }),
  front: new Geo.Finish({
    vertexColors: true,
    roughness: 0.3,
    emissive: 0xfff1d6,
    emissiveIntensity: 0,
  }),
  rear: new Geo.Finish({
    vertexColors: true,
    roughness: 0.3,
    emissive: 0xff2010,
    emissiveIntensity: 0,
  }),
};

// Shared across clones (including the player) and both lens states. No
// shader recompilation, extra texture lookup or per-frame random seed.
const parkedLenses = { front: carMaterials.front.clone(), rear: carMaterials.rear.clone() };

export function setCarLightsNight(f) {
  carMaterials.front.emissiveIntensity = 1.2 * f;
  carMaterials.rear.emissiveIntensity = 0.8 * f;
}

// A fleet of instanced cars of one model: setPose(i, x, y, z, heading[, pitch]) in local coordinates.
export class CarFleet {
  constructor(model, count, { colors = null, parked = false } = {}) {
    this.meshes = [];
    this.count = count;
    for (const k of PART_KEYS) {
      if (!model[k]) continue;
      const geometry = k === 'plate' ? model[k].clone() : model[k];
      if (k === 'plate')
        geometry.setAttribute(
          'plateIndex',
          new Geo.InstanceData(
            Float32Array.from({ length: count }, (_, i) => 1 + ((i * 23 + count) % 127)),
            1
          )
        );
      const m = new Geo.Batch(geometry, (parked && parkedLenses[k]) || carMaterials[k], count);
      m.name = 'vehicle-' + k;
      m.castShadow = ['paint', 'glass', 'body'].includes(k);
      m.receiveShadow = k !== 'contact';
      if (k === 'contact') m.userData.noAO = true;
      m.instanceMatrix.setUsage(Geo.dynamic);
      m.frustumCulled = false;
      if (k === 'paint') this.paint = m;
      this.meshes.push(m);
    }
    if (this.paint && colors) colors.forEach((c, i) => this.paint.setColorAt(i, new Geo.Pigment(c)));
    this._m = new Geo.Pose();
    this._q = new Geo.Rotation();
    this._e = new Geo.Angles(0, 0, 0, 'YZX');
    this._p = new Geo.Point();
    this._s = new Geo.Point(1, 1, 1);
  }

  setPose(i, x, y, z, heading, pitch = 0, roll = 0) {
    this._p.set(x, z, -y);
    this._e.set(roll, heading, pitch);
    this._q.setFromEuler(this._e);
    this._m.compose(this._p, this._q, this._s);
    for (const m of this.meshes) m.setMatrixAt(i, this._m);
    return this._m; // Shared until the next placement.
  }

  commit() {
    for (const m of this.meshes) m.instanceMatrix.needsUpdate = true;
  }
}

// Moving cars cannot share the static culler's snapshot. Pack visible LODs
// from their live poses and preserve colour and plate by original slot.
export class MovingFleet {
  constructor(model, colors) {
    this.axles = model.axles;
    if (model.running) this.wheels = new RollingWheels(model, carMaterials.body, colors.length);
    this.colors = colors.map((c) => new Geo.Pigment(c));
    this.batches = [model, model.far].filter(Boolean).map((geometry) => {
      const parts = geometry.running ? { ...geometry, body: geometry.running.chassis } : geometry;
      const fleet = new CarFleet(parts, colors.length, { colors });
      const plate = fleet.meshes.find((m) => m.name === 'vehicle-plate')?.geometry.attributes.plateIndex;
      return { fleet, plate, used: 0 };
    });
    this.meshes = this.batches.flatMap((b) => b.fleet.meshes);
    if (this.wheels) this.meshes.push(this.wheels.mesh);
    this.tiles = this.batches[0].plate?.array.slice();
    this.distant = new Uint8Array(colors.length);
  }

  setPose(id, x, y, z, heading, eye, pitch, roll, distance = 0, steering = 0) {
    const far =
      eye &&
      this.batches.length > 1 &&
      (x - eye.x) ** 2 + (y + eye.z) ** 2 + (z - eye.y) ** 2 > (this.distant[id] ? 48 : 55) ** 2;
    this.distant[id] = far ? 1 : 0;
    const batch = this.batches[this.distant[id]];
    const i = batch.used++;
    const pose = batch.fleet.setPose(i, x, y, z, heading, pitch, roll);
    if (!far) this.wheels?.place(i, distance, steering, pose);
    batch.fleet.paint?.setColorAt(i, this.colors[id]);
    if (batch.plate) batch.plate.setX(i, this.tiles[id]);
  }

  commit() {
    this.wheels?.commit(this.batches[0].used);
    for (const batch of this.batches) {
      const { fleet, plate, used } = batch;
      for (const mesh of fleet.meshes) mesh.count = used;
      if (used) {
        if (plate) plate.needsUpdate = true;
        if (fleet.paint) fleet.paint.instanceColor.needsUpdate = true;
        fleet.commit();
      }
      batch.used = 0;
    }
  }
}
