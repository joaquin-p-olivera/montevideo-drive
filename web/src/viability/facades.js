import * as THREE from 'three';

// The exported walls have a pair of triangles for each vertical span.
// Only detail complete street-facing spans along the fixed Solano route.
// More distant walls keep the S12 window atlas to limit geometry.
function frontages(city) {
  const { wall_pos: p, wall_bld: ids, wall_front: street } = city.arrays;
  const spans = new Map();
  for (let i = 0; i < ids.length; i += 3) {
    if (!street[i]) continue;
    const a = i * 3,
      b = a + 3,
      c = a + 6;
    const same = (u, v) => p[u] === p[v] && p[u + 1] === p[v + 1];
    // Follow the lower edge in winding order so +Z points outdoors.
    const [u, v, w] = same(a, b) ? [a, b, c] : same(b, c) ? [b, c, a] : [c, a, b];
    if (!same(u, v) || p[u + 2] === p[v + 2]) continue;
    const bottom = p[u + 2] > p[v + 2];
    const left = bottom ? v : w,
      right = bottom ? w : u;
    const x = p[left],
      y = p[left + 1],
      dx = p[right] - x,
      dy = p[right + 1] - y;
    const len = Math.hypot(dx, dy);
    const along = -(x + dx / 2 - 52) * 0.6 + (y + dy / 2) * 0.8;
    const across = (x + dx / 2 - 52) * 0.8 + (y + dy / 2) * 0.6;
    if (len < 2.4 || along < -50 || along > 560 || Math.abs(across) > 85) continue;
    const id = ids[i],
      data = city.buildings[id];
    const key = [id, x, y, dx, dy].join('/');
    if (!spans.has(key)) spans.set(key, { x, y, dx, dy, len, data, indices: [], height: Infinity });
    const span = spans.get(key);
    span.indices.push(i);
    span.height = Math.min(span.height, Math.max(p[u + 2], p[v + 2]) - data[0]);
    if (Math.abs(Math.min(p[u + 2], p[v + 2]) - data[0]) > 0.06) span.height = 0;
  }
  return [...spans.values()].filter((s) => s.indices.length === 2 && s.height >= 2.6);
}

// All transforms use metres, with +Y up and +Z coming out of the facade.
// The openings and finishes are procedural, aligned to survey geometry.
export async function facades({ scene, city, maps }) {
  const wall = scene.getObjectByName('wall');
  const { uv, position, color, normal } = wall.geometry.attributes;
  const relief = (maps.plasterNormal ??= await new THREE.TextureLoader().loadAsync(
    './textures/clay_plaster_nor_1k.jpg'
  ));
  relief.wrapS = relief.wrapT = THREE.RepeatWrapping;
  relief.channel = 1;
  const uv1 = uv.clone();
  // The base map samples a flat plaster patch at some vertices. Supply
  // explicit horizontal tangents, since UV0 derivatives there are zero.
  const tangent = new THREE.BufferAttribute(new Float32Array(4 * uv.count), 4);
  const tints = city.buildings.map((b) => new THREE.Color().setRGB(b[6], b[7], b[8], THREE.SRGBColorSpace));
  for (let i = 0; i < uv.count; ++i) {
    uv1.setXY(i, city.arrays.wall_u[i] / 2, position.getY(i) / 2);
    tangent.setXYZW(i, normal.getZ(i), 0, -normal.getX(i), 1);
    const tint = tints[city.arrays.wall_bld[i]];
    color.setXYZ(i, tint.r, tint.g, tint.b);
    if (!city.arrays.wall_front[i]) uv.setXY(i, 0.07, 0.55);
  }
  wall.geometry.setAttribute('uv1', uv1);
  wall.geometry.setAttribute('tangent', tangent);
  wall.material.normalMap = relief;
  wall.material.normalScale.set(0.44, 0.44);
  wall.material.roughness = 0.85;
  wall.material.needsUpdate = true;
  const trim = [],
    panes = [],
    slabs = [];
  const axis = new THREE.Vector3(0, 1, 0);
  const orientation = new THREE.Quaternion();
  const pos = new THREE.Vector3(),
    scale = new THREE.Vector3();
  for (const { indices, x, y, dx, dy, len, height, data } of frontages(city)) {
    // Replace the flat painted windows with the plaster sample.
    for (const i of indices) for (let k = i; k < i + 3; k++) uv.setXY(k, 0.07, 0.55);
    const [base, , seed, tower, style, , , , , floor, ground, shop] = data;
    orientation.setFromAxisAngle(axis, Math.atan2(dy, dx));
    function add(batch, u, h, d, width, rise, depth, tint) {
      pos.set(x + (u * dx + d * dy) / len, base + h, -y - (u * dy - d * dx) / len);
      batch.push([new THREE.Matrix4().compose(pos, orientation, scale.set(width, rise, depth)), tint]);
    }
    const bays = Math.max(1, Math.floor(len / 3.1));
    const pitch = len / bays;
    const width = Math.min(pitch * 0.68, tower ? 2.85 : 2.15);
    const metal = seed < 0.45 ? 0xe2ded5 : 0x434444;
    for (let level = 0; ; level++) {
      const h = level === 0 ? 0 : ground + (level - 1) * floor;
      if (!(h + 2.5 <= height) || floor <= 0) break;
      if (!level && shop) continue; // E owns the ground-floor shop windows.
      const balcony = level > 0 && len >= 5 && style !== 3 && (tower || seed > 0.58);
      for (let k = 0; k < bays; k++) {
        const u = (k + 0.5) * pitch;
        const entry = !level && k === Math.floor(seed * bays) && len > 4;
        const bottom = h + (entry ? -0.4 : balcony ? 0.09 : 0.81);
        const top = h + (tower ? 2.37 : 2.27);
        const mid = (bottom + top) / 2,
          rise = top - bottom;
        const w = entry ? 1.2 : width;
        // Backplate, tinted pane and divider have separate depths.
        add(trim, u, mid, 0.055, w + 0.14, rise + 0.14, 0.11, metal);
        const shade = (Math.floor(seed * 100) + level * 3 + k * 5) % 7;
        add(panes, u, mid, 0.115, w, rise, 1, entry ? 0x453d34 : shade < 2 ? 0xaca596 : 0x4f7385);
        add(trim, u, mid, 0.14, 0.052, rise, 0.048, metal);
        if (!entry) add(slabs, u, bottom - 0.064, 0.106, w + 0.3, 0.1, 0.212, 0xd0c9b9);
      }
      if (balcony) {
        const span = len - 0.48;
        add(slabs, len / 2, h - 0.088, 0.53, span, 0.18, 1.06, 0xe6e2d7);
        add(trim, len / 2, h + 1.02, 1, span, 0.06, 0.06, 0x373d41);
        add(trim, len / 2, h + 0.47, 1, span, 0.046, 0.045, 0x525b5e);
        const posts = Math.ceil(span / 1.4);
        for (let j = 0; j <= posts; j++)
          add(trim, 0.24 + (j * span) / posts, h + 0.5, 1, 0.044, 1, 0.044, 0x45494a);
        for (const u of [0.24, len - 0.24]) add(trim, u, h + 1.02, 0.49, 0.055, 0.059, 0.98, 0x373d41);
      }
    }
  }
  uv.needsUpdate = color.needsUpdate = true;
  function batch(name, parts, geometry, options) {
    const material = new THREE.MeshStandardMaterial(options);
    const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
    mesh.name = 'viability-' + name;
    const tint = new THREE.Color();
    parts.forEach(([matrix, hex], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, tint.setHex(hex));
    });
    scene.add(mesh);
  }
  const glass = new THREE.PlaneGeometry();
  glass.setAttribute(
    'color',
    new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 0.29, 0.34, 0.4, 0.29, 0.34, 0.4], 3)
  );
  batch('windows', panes, glass, { roughness: 0.13, metalness: 0.22, vertexColors: true });
  batch('aluminium', trim, new THREE.BoxGeometry(), { roughness: 0.42, metalness: 0.36 });
  batch('concrete', slabs, new THREE.BoxGeometry(), { roughness: 0.9 });
  return {};
}
