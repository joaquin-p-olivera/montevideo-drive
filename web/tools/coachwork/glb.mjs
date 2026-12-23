// Offline exporter for the flat, indexed bodywork and wheel primitives.
// Keep custom door distances and align every vertex to glTF's four-byte boundary.
export function encodeVehicle(model) {
  const blocks = [],
    nodes = [],
    meshes = [],
    materials = [],
    accessors = [],
    bufferViews = [];
  let offset = 0;
  function store(attr, index = false) {
    const { array, itemSize: n, count } = attr,
      size = array.BYTES_PER_ELEMENT;
    const stride = index ? size : Math.ceil((n * size) / 4) * 4;
    const bytes = Buffer.alloc(Math.ceil((stride * count) / 4) * 4);
    const source = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    if (stride === n * size) source.copy(bytes);
    else for (let i = 0; i < count; i++) source.copy(bytes, i * stride, i * n * size, (i + 1) * n * size);
    const min = Array(n).fill(Infinity),
      max = Array(n).fill(-Infinity);
    for (let i = 0; i < array.length; i++) {
      const v = array[i];
      if (!Number.isFinite(v)) throw Error('Non-finite vehicle channel');
      min[i % n] = Math.min(min[i % n], v);
      max[i % n] = Math.max(max[i % n], v);
    }
    blocks.push(bytes);
    bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: stride * count,
      target: index ? 34963 : 34962,
      byteStride: index ? undefined : stride,
    });
    offset += bytes.length;
    return (
      accessors.push({
        bufferView: bufferViews.length - 1,
        count,
        min,
        max,
        normalized: attr.normalized || undefined,
        type: n === 1 ? 'SCALAR' : 'VEC' + n,
        componentType: array instanceof Float32Array ? 5126 : size === 2 ? 5123 : 5125,
      }) - 1
    );
  }
  for (const { geometry: g, material: m, name } of model.children) {
    const attributes = {};
    for (const [key, attr] of Object.entries(g.attributes))
      attributes[{ uv: 'TEXCOORD_0', color: 'COLOR_0' }[key] ?? key.toUpperCase()] = store(attr);
    const material =
      materials.push({
        name: m.name,
        pbrMetallicRoughness: {
          baseColorFactor: [m.color.r, m.color.g, m.color.b, 1],
          metallicFactor: m.metalness,
          roughnessFactor: m.roughness,
        },
      }) - 1;
    nodes.push({ name, mesh: meshes.length });
    meshes.push({ primitives: [{ attributes, indices: store(g.index, true), material }] });
  }
  const text = Buffer.from(
    JSON.stringify({
      asset: { version: '2.0', generator: 'Montevideo Drive' },
      buffers: [{ byteLength: offset }],
      accessors,
      bufferViews,
      materials,
      nodes,
      meshes,
      scenes: [{ nodes: nodes.map((_, i) => i) }],
      scene: 0,
    })
  );
  const json = Buffer.alloc(Math.ceil(text.length / 4) * 4, 32);
  text.copy(json);
  const words = (...nums) => {
    const b = Buffer.alloc(nums.length * 4);
    nums.forEach((v, i) => b.writeUInt32LE(v, 4 * i));
    return b;
  };
  return Buffer.concat([
    words(0x46546c67, 2, 28 + json.length + offset, json.length, 0x4e4f534a),
    json,
    words(offset, 0x004e4942),
    ...blocks,
  ]);
}
