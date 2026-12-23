import { duneCover } from './coastal-cover.js';
import * as THREE from 'three';
import { canopyTime } from './canopy-time.mjs';

// The same yard strips that the terrain shader paints on Rambla de Chile.
// In this strip the concrete driveway bands override aerial colour.
export function gardenAt(x, y) {
  const dx = x + 33.72234,
    dy = y - 116.12997;
  const t = dx * 0.80540968 + dy * 0.59271852;
  const depth = -dx * 0.59271852 + dy * 0.80540968 + 0.097 * t + 188.3;
  if (t < 65 || t > 125 || depth < 0 || depth > 13.5) return null;
  const lot = t + 0.09 * depth;
  return (
    depth > 0.4 &&
    depth < 12.9 &&
    [
      [65.5, 72.3],
      [75.6, 80.3],
      [92.1, 94.8],
      [96.8, 102.7],
      [115.8, 121.6],
    ].some(([a, b]) => lot > a + 0.18 && lot < b - 0.18)
  );
}

// Sample the same triangle as buildTerrain. Never scatter over a roof,
// a paved cell or the lowered boundary of a road. At the mapped garden
// edge, interpolate the actual lowered triangle rather than leaving a gap.
export function grassHeight(ground, x, y) {
  const { w, h, cell, nx, ny, height, flags, roofTop } = ground;
  const u = (x + w / 2) / cell - 0.5,
    v = (h / 2 - y) / cell - 0.5;
  const i = Math.floor(u),
    j = Math.floor(v);
  if (i < 0 || i >= nx - 1 || j < 0 || j >= ny - 1) return null;
  const k = j * nx + i;
  const garden = gardenAt(x, y);
  if (garden === false || flags[k + Math.round(v - j) * nx + Math.round(u - i)] & 12) return null;
  for (const n of [k, k + 1, k + nx, k + nx + 1])
    if ((!garden && flags[n] & 13) || roofTop[n] || height[n] < 1) return null;
  const z = (n) => height[n] - (flags[n] & 1 ? ground.sink : 0);
  const a = u - i,
    b = v - j;
  return a + b <= 1
    ? z(k) * (1 - a - b) + a * z(k + 1) + b * z(k + nx)
    : z(k + nx + 1) * (a + b - 1) + (1 - a) * z(k + nx) + (1 - b) * z(k + 1);
}

// Short grass at the foot of the inventoried Washingtonias, where
// Mapillary 2251111972358992 shows broken edges in the paved strip.
export function palmTufts(ground, palms) {
  const tufts = [];
  for (const [x, y, , , kind] of palms) {
    if (kind !== 0 || x < 174 || x > 245 || Math.abs(y - 0.61 * x + 89) > 3) continue;
    for (let j = 0; j < 21; j++) {
      const angle = j * 2.4 + x;
      const r = 0.34 + 0.22 * (1 + Math.sin(y + 12.1 * j));
      const u = x + r * Math.cos(angle),
        v = y + r * Math.sin(angle);
      if (ground.roadAt(u, v) !== undefined) continue;
      tufts.push([u, v, ground.heightAt(u, v), angle, 0.54 + 0.48 * Math.cos(j * 0.71 + x) ** 2]);
    }
  }
  return tufts;
}

export function vergeGrass(ground, ortho, palms = [], ahead = true) {
  const roots = palmTufts(ground, palms);
  const { w, h } = ground;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w);
  canvas.height = Math.ceil(h);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(ortho.image, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  function lawn(x, y) {
    const mapped = gardenAt(x, y);
    if (mapped !== null) return mapped;
    const natural = duneCover(x, y);
    if (natural !== null) return natural > 0.54;
    const k = 4 * (Math.floor(h / 2 - y) * canvas.width + Math.floor(x + w / 2));
    const green = pixels[k + 1];
    return green > 58 && green > pixels[k] + 9 && green > pixels[k + 2] + 12;
  }
  const pos = [],
    colors = [],
    wings = [];
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4,
      dx = Math.sin(a),
      dz = Math.cos(a),
      r = 0.035 + (0.12 * (i % 5)) / 4;
    const x = dx * r,
      z = dz * r;
    pos.push(
      x - 0.012 * dz,
      -0.024,
      z + 0.012 * dx,
      x + 0.012 * dz,
      -0.024,
      z - 0.012 * dx,
      x + 0.056 * dx,
      0.06 + (0.058 * (i % 7)) / 6,
      z + 0.056 * dz
    );
    wings.push(-0.012 * dz, 0.012 * dx, 0.012 * dz, -0.012 * dx, 0, 0);
    colors.push(0.026, 0.049, 0.012, 0.035, 0.054, 0.022, 0.231, 0.298, 0.072);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const focus = new THREE.Vector3();
  const budget = 18000;
  const reach = ahead ? new THREE.InstancedBufferAttribute(new Uint8Array(budget), 1) : null;
  if (ahead) {
    g.setAttribute('grassReach', reach);
    g.setAttribute('grassWing', new THREE.Float32BufferAttribute(wings, 2));
  }
  const material = new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 1,
  });
  material.customProgramCacheKey = () => (ahead ? 'grass-ahead' : 'grass-radial');
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grassTime = canopyTime;
    if (ahead) {
      shader.uniforms.grassFocus = { value: focus };
      // Both sides of a blade share the lawn's upward irradiance.
      // A back face flipping to black looks like a blinking pixel.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        `
        #include <normal_fragment_begin>
        normal *= faceDirection;
      `
      );
      shader.vertexShader =
        'uniform vec3 grassFocus; attribute float grassReach; attribute vec2 grassWing;\n' +
        shader.vertexShader;
    }
    shader.vertexShader =
      'uniform float grassTime;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vec3 root=instanceMatrix[3].xyz;
      float gust=sin(grassTime*2.2+dot(root.xz,vec2(.85,.48)));
      transformed.x+=max(0.,position.y)*gust*.23;
    ` +
          (ahead
            ? `
      // Broaden distant blades before they become dots. Collapse to the
      // root rather than sinking through the seaward side of steep slopes.
      float farBlade=smoothstep(8.,28.,distance(cameraPosition,root));
      transformed.xz+=grassWing*1.8*farBlade;
      vNormal=normalize(viewMatrix[1].xyz + (.53-.36*farBlade)*vNormal);
      vColor.rgb=mix(vColor.rgb,vec3(.089,.124,.028),.58*farBlade);
      transformed*=1.-smoothstep(.62*grassReach,grassReach,distance(grassFocus,root));
    `
            : 'transformed.y-=.17*smoothstep(13.,18.,distance(cameraPosition,root));')
      );
  };
  // Only the current patch lives on the GPU. Use a stable cell hash across
  // updates to prevent tufts moving when the camera crosses a tile edge.
  const mesh = new THREE.InstancedMesh(g, material, budget);
  mesh.name = 'verge-grass';
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.userData.noAO = true;
  const m = new THREE.Matrix4();
  // One toroidal cache just wider than the 62 m working set. A turn or
  // a 3 m scroll only resamples new cells and cells gaining a denser tier.
  const cache = new Array(64 * 64);
  function cellAt(i, j, requested) {
    const key = (j & 63) * 64 + (i & 63);
    const cached = cache[key];
    if (cached && cached.i === i && cached.j === j && cached.count >= requested) return cached;
    const cell = (cache[key] = { i, j, count: requested, matrices: null });
    const border = gardenAt(i + 0.5, j + 0.5) !== null;
    if (!border && (!lawn(i + 0.5, j + 0.5) || grassHeight(ground, i + 0.5, j + 0.5) === null)) {
      cell.count = 36;
      return cell;
    }
    const dune = duneCover(i + 0.5, j + 0.5) !== null;
    const density = border ? 6 : dune ? 3 : 4;
    // Broad clumps and shorter grass in the sheltered strip.
    const scale = dune ? 0.85 + 0.24 * Math.sin(i * 0.74 + j * 0.46) * Math.sin(j * 0.91 - i * 0.29) : 1;
    let seed = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0;
    const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const total = density * density;
    const count = Math.min(total, requested);
    cell.matrices = new Float32Array(16 * count);
    const offset = (seed >>> 16) % total,
      stride = Math.floor((total - 1) / 2);
    for (let k = 0; k < count; k++) {
      // A coprime stride across 3², 4² or 6² slots avoids taking only
      // the first row in sparse cells. Keep the same seed at every LOD.
      const slot = ahead ? (offset + k * stride) % total : k;
      const a = Math.floor(slot / density),
        b = slot % density;
      const x = i + (a + rnd()) / density,
        y = j + (b + rnd()) / density;
      const height = grassHeight(ground, x, y);
      if (height === null || !lawn(x, y)) continue;
      m.makeRotationY(6.28 * rnd());
      m.elements[5] = (0.65 + 0.52 * rnd()) * scale;
      m.setPosition(x, height, -y).toArray(cell.matrices, k * 16);
    }
    return cell;
  }
  let lastX, lastY, lastHeight;
  function update(eye, forward) {
    // The chase camera sits 8.5–11 m behind the car. Follow the horizontal
    // projection continuously, even between CPU uploads and during turns.
    focus.copy(eye);
    if (ahead && forward) {
      focus.x += 10.5 * forward.x;
      focus.z += 10.5 * forward.z;
    }
    const cx = Math.round(focus.x / 3) * 3,
      cy = Math.round(-focus.z / 3) * 3;
    const h = Math.round(eye.y / 3) * 3;
    if (cx === lastX && cy === lastY && h === lastHeight) return;
    lastHeight = h;
    lastX = cx;
    lastY = cy;
    let n = 0;
    for (const [x, y, z, angle, size] of roots) {
      if ((x - cx) ** 2 + (y - cy) ** 2 + (z - h) ** 2 > 22 * 22 || n >= budget) continue;
      m.makeRotationY(angle);
      m.elements[5] = size;
      if (ahead) reach.array[n] = 18;
      mesh.setMatrixAt(n++, m.setPosition(x, z, -y));
    }
    // 3 m padding covers the snapped centre plus the half-cell diagonal
    // (1.5√2 + .5√2). Only fully collapsed tufts can enter or leave.
    const radius = ahead ? 31 : 21;
    for (let j = cy - radius; j < cy + radius; j++)
      for (let i = cx - radius; i < cx + radius; i++) {
        const flat = (i + 0.5 - cx) ** 2 + (j + 0.5 - cy) ** 2;
        if (flat > radius * radius) continue;
        const rise = ground.heightAt(i + 0.5, j + 0.5) - h;
        if (ahead ? Math.abs(rise) > 32 : flat + rise * rise > 22 * 22) continue;
        // Stable nested subsets. Full lawns use 16, 4, then 2 tufts/m².
        // Even an unbroken lawn needs only 16,232 slots plus palm roots.
        const count = ahead ? (flat <= 14 * 14 ? 16 : flat <= 21 * 21 ? 4 : 2) : 36;
        const { matrices } = cellAt(i, j, count);
        if (!matrices) continue;
        const end = Math.min(matrices.length / 16, count);
        for (let k = 0; k < end && n < budget; k++) {
          if (!matrices[k * 16 + 15]) continue; // rejected cell slot
          if (ahead) reach.array[n] = k < 2 ? 28 : k < 4 ? 18 : 11;
          mesh.setMatrixAt(n++, m.fromArray(matrices, k * 16));
        }
      }
    mesh.count = n;
    mesh.instanceMatrix.clearUpdateRanges();
    reach?.clearUpdateRanges();
    if (n) {
      mesh.instanceMatrix.addUpdateRange(0, n * 16);
      mesh.instanceMatrix.needsUpdate = true;
      if (ahead) {
        reach.addUpdateRange(0, n);
        reach.needsUpdate = true;
      }
    }
  }
  return { mesh, update };
}
