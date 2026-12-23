import { BufferGeometry, BufferAttribute } from 'three';
import { assetBytes, assetStreams } from './asset-streams.js';
import { CAR_TYPES, carContact } from '../carmodels.js';
import { unpackCar } from '../coachwork.js';

// Only the shared traffic simulator and the stationary lab need legacy
// geometry for wheel merging. Never construct a second scene graph.
function fleetModel(bytes, type) {
  const { parts } = assetStreams(bytes);
  return unpackCar(
    {
      traverse(visit) {
        for (const { name, geometry } of parts) {
          const g = new BufferGeometry();
          g.setIndex(new BufferAttribute(geometry.index.array, 1));
          for (const [k, a] of Object.entries(geometry.attributes))
            g.setAttribute(k, new BufferAttribute(a.array, a.itemSize));
          visit({ name, geometry: g, isMesh: true });
        }
      },
    },
    type
  );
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
  if (!moving) return fleetModel(bytes, type);
  const model = Object.fromEntries(assetStreams(bytes).parts.map((p) => [p.name, p.geometry]));
  const size = CAR_TYPES[type];
  const { axles, contact } = carContact(size);
  model.paint.attributes.doorJoints = model.paint.attributes._doorjoints;
  return { ...model, contact, axles, running: { wheel: model.wheel, radius: size.r } };
}
