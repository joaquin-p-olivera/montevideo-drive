import { shared, packed, applyAtlas } from './wardrobe.js';
import { outfit } from './outfit.js';

const scenes = new WeakMap();
const base = './babylon/diversity/';
export async function catalog(scene) {
  let request = scenes.get(scene);
  if (!request) {
    request = fetch(base + 'cast.json').then(async (response) => {
      if (!response.ok) throw Error('Cast not published');
      const pages = await response.json();
      const atlas = [];
      return async (index) => {
        const i = Math.floor(index / 8),
          page = pages[i],
          entry = page.actors[index % 8];
        const path = base + i + '/';
        atlas[i] ??= shared(scene, page, path);
        const pack = await packed(path + entry.file);
        return { entry, pack, materials: atlas[i] };
      };
    });
    scenes.set(scene, request);
  }
  return request;
}

export function pairIndex(value, key) {
  if (!/^(?:[0-9]|1[0-5])$/.test(value)) return null;
  return Number(value) * 2 + Number(key === 'resident');
}
export function dress(scene, person, { entry, materials, pack }) {
  const update = applyAtlas(person.assets, materials, pack);
  const accessories = outfit(scene, person, entry);
  const animate = person.animate;
  function detail(distance, forced) {
    const lod = update(distance, forced);
    for (const mesh of accessories) mesh.setEnabled(lod < 2);
    return lod;
  }
  return {
    ...person,
    motionKey: entry.key.startsWith('f') ? 'resident' : 'commuter',
    entry,
    detail,
    accessories,
    animate(...args) {
      animate(...args);
      for (const mesh of accessories) if (mesh.isEnabled()) mesh.metadata?.refit?.();
      if (scene.activeCamera)
        detail(scene.activeCamera.globalPosition.subtract(person.mesh.position).length());
    },
  };
}
