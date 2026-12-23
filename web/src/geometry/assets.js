import { assetStreams, assetBytes } from '../babylon/asset-streams.js';
import { Assembly, Part, Streams, Attribute, Finish } from './streams.js';

export class AssetReader {
  async loadAsync(url) {
    return this.parseAsync(await assetBytes(url));
  }
  async parseAsync(buffer) {
    const scene = new Assembly(),
      associations = new Map();
    const { json, parts } = assetStreams(buffer);
    for (const { name, geometry, material } of parts) {
      const shape = new Streams().setIndex(geometry.index.array);
      for (const [key, a] of Object.entries(geometry.attributes))
        shape.setAttribute(key, new Attribute(a.array, a.itemSize));
      const part = new Part(shape, new Finish({ name: material?.name }));
      part.name = name;
      associations.set(part, { primitives: associations.size });
      scene.add(part);
    }
    return { scene, parser: { json, associations } };
  }
}
