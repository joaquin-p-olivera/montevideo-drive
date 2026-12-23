import { assetStreams, assetBytes } from '../babylon/asset-streams.js';
import { Assembly, Part, Streams, Attribute, Finish } from './streams.js';

export class AssetReader {
  async loadAsync(url) {
    return this.parseAsync(await assetBytes(url));
  }
  async parseAsync(buffer) {
    const scene = new Assembly(),
      associations = new Map();
    const { json, parts } = assetStreams(buffer, true);
    const shapes = new Map(),
      surfaces = new Map();
    for (const { name, geometry, material, node, primitive } of parts) {
      const shape = new Streams().setIndex(geometry.index.array);
      for (const [key, a] of Object.entries(geometry.attributes))
        shape.setAttribute(key, new Attribute(a.array, a.itemSize));
      shape.computeBoundingBox();
      if (!shapes.has(primitive)) shapes.set(primitive, shape);
      if (!surfaces.has(material)) {
        const p = material?.pbrMetallicRoughness;
        const surface = new Finish({
          side: material?.doubleSided ? 2 : 0,
          name: material?.name,
          metalness: p?.metallicFactor ?? 0,
          roughness: p?.roughnessFactor ?? 1,
        });
        if (p?.baseColorFactor) surface.color.fromArray(p.baseColorFactor);
        surfaces.set(material, surface);
      }
      const part = new Part(shapes.get(primitive), surfaces.get(material));
      part.userData = { ...node.extras, name };
      if (node.translation) part.position.fromArray(node.translation);
      if (node.scale) part.scale.fromArray(node.scale);
      if (node.rotation) part.quaternion.copyFromFloats(...node.rotation);
      if (node.matrix) {
        part.matrixAutoUpdate = false;
        part.matrix.fromArray(node.matrix);
      } else part.updateMatrix();

      part.name = name ?? '';
      associations.set(part, { primitives: associations.size });
      scene.add(part);
    }
    return { scene, parser: { json, associations } };
  }
}
