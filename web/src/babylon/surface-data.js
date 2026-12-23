// CPU streams consumed directly by the district batcher. Survey metres,
// right-handed winding and linear RGB stay unchanged through tile splits.
export function linear(s) {
  return s < 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
export function paint(hex) {
  return {
    r: linear(((hex >> 16) & 255) / 255),
    g: linear(((hex >> 8) & 255) / 255),
    b: linear((hex & 255) / 255),
  };
}
export function channel(array, stride) {
  return {
    array,
    itemSize: stride,
    getComponent: (i, k) => array[i * stride + k],
    setXYZ(i, x, y, z) {
      array[stride * i] = x;
      array[stride * i + 1] = y;
      array[stride * i + 2] = z;
    },
    setZ(i, z) {
      array[stride * i + 2] = z;
    },
    setXY: (i, x, y) => {
      array[i * stride] = x;
      array[i * stride + 1] = y;
    },
    count: array.length / stride,
    getX: (i) => array[stride * i],
    getY: (i) => array[stride * i + 1],
    getZ: (i) => array[stride * i + 2],
  };
}
export function triangles(positions, indices, colors, uv, normals) {
  const p = Float32Array.from(positions);
  const count = p.length / 3;
  const Type = count > 65535 ? Uint32Array : Uint16Array;
  const order = indices && Type.from(indices);
  const attributes = { position: channel(p, 3) };
  if (colors) attributes.color = channel(Float32Array.from(colors), 3);
  if (uv) attributes.uv = channel(Float32Array.from(uv), 2);
  if (!normals) {
    // Weight shared corners by triangle area, including the coarse ground.
    normals = new Float32Array(p.length);
    for (let i = 0; i < (order?.length ?? count); i += 3) {
      const a = 3 * (order ? order[i] : i),
        b = 3 * (order ? order[i + 1] : i + 1),
        c = 3 * (order ? order[i + 2] : i + 2);
      const x = p[b] - p[a],
        y = p[b + 1] - p[a + 1],
        z = p[b + 2] - p[a + 2];
      const u = p[c] - p[a],
        v = p[c + 1] - p[a + 1],
        w = p[c + 2] - p[a + 2];
      for (const k of [a, b, c]) {
        normals[k] += y * w - z * v;
        normals[k + 1] += z * u - x * w;
        normals[k + 2] += x * v - y * u;
      }
    }
    for (let i = 0; i < p.length; i += 3) {
      const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
      normals[i] /= len;
      normals[i + 1] /= len;
      normals[i + 2] /= len;
    }
  }
  attributes.normal = channel(normals, 3);
  return { attributes, index: order ? channel(order, 1) : null };
}
