import * as THREE from 'three';

const groundLayers = new Set(['terrain', 'road', 'road_concrete', 'sidewalk', 'curb', 'mark']);

// Static, top-down contact occlusion for the same MeshStandardMaterial path
// on both backends. The red channel stores ambient visibility. Shared edges
// use minimum visibility so drawing the same edge twice cannot darken it.
function contacts(city, trees) {
  const [w, h] = city.size;
  const nx = Math.ceil(w * 2),
    ny = Math.ceil(h * 2);
  const bytes = new Uint8Array(nx * ny).fill(255);
  function stamp(x, y, radius, strength) {
    const u = (0.5 + x / w) * nx - 0.5;
    const v = (0.5 + y / h) * ny - 0.5;
    const r = radius * 2;
    for (let j = Math.max(0, Math.ceil(v - r)); j <= Math.min(ny - 1, v + r); ++j) {
      for (let i = Math.max(0, Math.ceil(u - r)); i <= Math.min(nx - 1, u + r); ++i) {
        const d = 1 - ((i - u) ** 2 + (j - v) ** 2) / (r * r);
        if (d > 0) bytes[j * nx + i] = Math.min(bytes[j * nx + i], 255 - strength * d * d);
      }
    }
  }
  function edge(p, a, b, radius, strength) {
    const dx = p[b] - p[a],
      dy = p[b + 1] - p[a + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 3));
    for (let i = 0; i <= n; ++i) stamp(p[a] + (dx * i) / n, p[a + 1] + (dy * i) / n, radius, strength);
  }
  const { curb_pos: curb, wall_pos: wall, wall_bld: ids } = city.arrays;
  // First two vertices of each curb quad follow its foot.
  for (let i = 0; i < curb.length; i += 12) edge(curb, i, i + 3, 0.78, 142);
  for (let i = 0; i < ids.length; i += 3) {
    const base = city.buildings[ids[i]][0];
    for (let j = 0; j < 3; ++j) {
      const a = (i + j) * 3,
        b = (i + ((j + 1) % 3)) * 3;
      if (wall[a + 2] <= base + 0.25 && wall[b + 2] <= base + 0.25) edge(wall, a, b, 1.25, 185);
    }
  }
  for (const [x, y] of trees) stamp(x, y, 1.05, 202);
  const ao = new THREE.DataTexture(bytes, nx, ny, THREE.RedFormat);
  ao.channel = 1;
  ao.magFilter = THREE.LinearFilter;
  ao.minFilter = THREE.LinearMipmapLinearFilter;
  ao.generateMipmaps = true;
  ao.needsUpdate = true;
  return ao;
}

export async function lighting({ scene, city, props, camera, renderer }) {
  const sun = scene.children.find((o) => o.isDirectionalLight);
  const sky = scene.children.find((o) => o.isHemisphereLight);
  const ao = contacts(city, props.trees);
  const [w, h] = city.size;
  scene.traverse((o) => {
    if (!o.isMesh || o.material.transparent) return;
    o.receiveShadow = true;
    if (!groundLayers.has(o.name)) {
      o.castShadow = true;
      return;
    }
    // Preserve the tiled albedo UVs. North is negative Z after populate().
    const p = o.geometry.attributes.position;
    const uv = new THREE.BufferAttribute(new Float32Array(2 * p.count), 2);
    for (let i = 0; i < p.count; ++i) uv.setXY(i, 0.5 + p.getX(i) / w, 0.5 - p.getZ(i) / h);
    o.geometry.setAttribute('uv1', uv);
    o.material.aoMap = ao;
    o.material.needsUpdate = true;
  });

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  sky.intensity = 1.6;
  sun.intensity = 3;
  sun.castShadow = true;
  scene.add(sun.target);
  const shadow = sun.shadow;
  const halfWidth = 80;
  shadow.mapSize.set(1024, 1024);
  shadow.normalBias = 0.055;
  shadow.bias = -0.00015;
  Object.assign(shadow.camera, {
    left: -halfWidth,
    bottom: -halfWidth,
    right: halfWidth,
    top: halfWidth,
    near: 1,
    far: 420,
  });
  shadow.camera.updateProjectionMatrix();

  // Stabilize the moving light in its image plane, including on slopes.
  const texel = (2 * halfWidth) / shadow.mapSize.x;
  const direction = sun.position.clone().normalize();
  const right = new THREE.Vector3().crossVectors(sun.up, direction).normalize();
  const up = new THREE.Vector3().crossVectors(direction, right);
  const axes = [right, up];
  function update() {
    const target = sun.target.position;
    camera.getWorldDirection(target).multiplyScalar(46).add(camera.position);
    for (const axis of axes) {
      const projection = target.dot(axis);
      target.addScaledVector(axis, Math.round(projection / texel) * texel - projection);
    }
    sun.position.copy(target).addScaledVector(direction, 200);
  }
  update();
  return {
    update,
    dispose() {
      ao.dispose();
      sun.dispose();
    },
  };
}
