import { channel } from './surface-data.js';
import { assetBytes, assetStreams } from './asset-streams.js';
import { CAR_TYPES, carContact } from '../carmodels.js';

function fleetModel(bytes, type) {
  const { parts } = assetStreams(bytes);
  const model = Object.fromEntries(parts.map((p) => [p.name, p.geometry]));
  const size = CAR_TYPES[type];
  for (const key of ['paint', 'body', 'front', 'rear', 'glass', 'plate', 'wheel']) {
    const a = model[key]?.attributes;
    if (!a?.normal || !(key === 'plate' ? a.uv : a.color)) throw Error('Missing vehicle part ' + key);
  }
  if (!model.paint.attributes._doorjoints) throw Error('Missing body seams');
  model.paint.attributes.doorJoints = model.paint.attributes._doorjoints;
  const { wheel, body } = model;
  const pos = wheel.attributes.position;
  const rubber = channel(new Float32Array(3 * pos.count), 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / size.r,
      y = pos.getY(i) / size.r;
    if (x * x + y * y > 0.48) rubber.setXYZ(i, x, y, pos.getZ(i) / 0.12);
  }
  wheel.attributes.rubberCoord = rubber;
  return { ...model, ...carContact(size), running: { wheel, chassis: body, radius: size.r } };
}
export async function streetModels() {
  const models = {};
  await Promise.all(
    ['sedan', 'suv', 'hatch', 'pickup', 'wagon', 'van'].map(async (type) => {
      const file = type + '-street.glb',
        base = './models/buceo/';
      const compressed = globalThis.FLEET_FILES?.[file];
      if (compressed) {
        try {
          models[type] = fleetModel(await assetBytes(base + compressed, true), type);
          return;
        } catch {
          console.warn('Retrying uncompressed vehicle', type);
        }
      }
      try {
        models[type] = fleetModel(await assetBytes(base + file + '?v=v3'), type);
      } catch (error) {
        console.warn('Using lower detail vehicle', type, error);
      }
    })
  );
  return models;
}

export function playerModel(bytes, type, moving) {
  const model = fleetModel(bytes, type);
  if (!moving) {
    const {
      axles: [a, b],
      running: { wheel, radius },
    } = model;
    model.fixedWheels = [];
    for (const x of [-a, a])
      for (const side of [-1, 1]) {
        const attributes = { ...wheel.attributes };
        for (const name of ['position', 'normal']) {
          const src = attributes[name];
          const out = channel(new Float32Array(src.array.length), 3);
          for (let i = 0; i < src.count; i++) {
            const point = name === 'position';
            out.setXYZ(
              i,
              src.getX(i) * side + (point ? x : 0),
              src.getY(i) + (point ? radius : 0),
              src.getZ(i) * side + (point ? side * b : 0)
            );
          }
          attributes[name] = out;
        }
        model.fixedWheels.push({ ...wheel, attributes });
      }
  }
  return model;
}
