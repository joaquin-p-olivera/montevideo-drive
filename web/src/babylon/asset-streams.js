// The municipal panels and our vehicles are static, untransformed triangle
// lists. Reject other GLB features instead of silently relocating a mesh.
import { channel } from './surface-data.js';
const widths = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const types = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const fields = {
  POSITION: 'position',
  NORMAL: 'normal',
  TEXCOORD_0: 'uv',
  COLOR_0: 'color',
  _DOORJOINTS: '_doorjoints',
  _SKY: '_sky',
};
export function glbAccessors(buffer) {
  const view = new DataView(buffer);
  const word = (i) => view.getUint32(i, true);
  if (word(0) !== 0x46546c67 || word(4) !== 2 || word(8) !== buffer.byteLength || word(16) !== 0x4e4f534a)
    throw Error('Invalid GLB header');
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, word(12))));
  const start = 28 + word(12);
  if (
    word(start - 4) !== 0x004e4942 ||
    start + word(start - 8) !== buffer.byteLength ||
    json.buffers.length !== 1 ||
    json.extensionsRequired?.length
  )
    throw Error('Unsupported GLB layout');
  function slice(index) {
    const v = json.bufferViews[index];
    const offset = v.byteOffset ?? 0;
    if (v.buffer !== 0 || offset < 0 || offset + v.byteLength > buffer.byteLength - start)
      throw Error('Invalid buffer view');
    return new Uint8Array(buffer, start + offset, v.byteLength);
  }
  function read(index) {
    const a = json.accessors[index],
      T = types[a.componentType],
      width = widths[a.type];
    if (!T || !width || a.sparse || !Number.isSafeInteger(a.count) || a.count <= 0)
      throw Error('Unsupported accessor');
    const bytes = slice(a.bufferView),
      size = T.BYTES_PER_ELEMENT,
      stride = (json.bufferViews[a.bufferView].byteStride ?? width * size) / size,
      offset = a.byteOffset ?? 0;
    if (
      !Number.isInteger(stride) ||
      stride < width ||
      offset < 0 ||
      offset + ((a.count - 1) * stride + width) * size > bytes.length
    )
      throw Error('Invalid accessor range');
    const raw = new T(buffer, bytes.byteOffset + offset, (a.count - 1) * stride + width);
    if (!a.normalized && stride === width) return channel(raw, width);
    const out = new Float32Array(width * a.count);
    const scale = a.normalized ? 1 / (2 ** (size * 8) - 1) : 1;
    for (let i = 0; i < a.count; i++)
      for (let k = 0; k < width; k++) out[i * width + k] = raw[i * stride + k] * scale;
    return channel(out, width);
  }
  return { json, read, slice };
}

export function assetStreams(buffer, localNodes = false) {
  const { json, read, slice } = glbAccessors(buffer);
  const parts = [];
  for (const node of json.nodes) {
    if (
      (!localNodes && (node.translation || node.rotation || node.scale || node.matrix)) ||
      node.skin !== undefined
    )
      throw Error('Expected baked transforms');
    if (node.mesh === undefined) continue;
    for (const primitive of json.meshes[node.mesh].primitives) {
      if ((primitive.mode ?? 4) !== 4 || primitive.targets) throw Error('Expected static triangles');
      const attributes = {};
      for (const [semantic, key] of Object.entries(fields))
        if (semantic in primitive.attributes) attributes[key] = read(primitive.attributes[semantic]);
      const index = read(primitive.indices);
      if (
        !attributes.position ||
        !attributes.normal ||
        index.count % 3 ||
        index.itemSize !== 1 ||
        !(index.array instanceof Uint16Array || index.array instanceof Uint32Array) ||
        Object.values(attributes).some((a) => a.count !== attributes.position.count) ||
        invalidIndices(index.array, attributes.position.count)
      )
        throw Error('Invalid triangle stream');
      parts.push({
        name: node.name,
        node,
        primitive,
        material: json.materials?.[primitive.material],
        geometry: { index, attributes },
      });
    }
  }
  return { json, parts, slice };
}

export async function assetBytes(url, packed = false) {
  const response = await fetch(url);
  if (!response.ok) throw Error('Asset HTTP ' + response.status);
  return packed
    ? new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : response.arrayBuffer();
}
function invalidIndices(indices, limit) {
  for (let k = 0; k < indices.length; k++) if (indices[k] >= limit) return true;
  return false;
}
