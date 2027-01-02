import { shadowBatch } from './cascade-culling.js';
import { localBox } from './instance-view.js';
import { CityMaterial } from './city-material.js';
import { lowerCrown, rootCollar } from './street-grove.js';
import { Color3, Mesh, PBRMaterial, VertexData } from '@babylonjs/core';
import { Vector3 } from '@babylonjs/core';
import { palmInstances } from '../palm-instances.js';

// Extend the low bifurcations in props.trunkGeometry to the outer sprays:
// one shared tapered mesh for the entire set of near stems. Positions are
// in the trunk's anisotropic space (typical scale 2.2 x 10 x 2.2 m).
function shoots(data, district, street) {
  const point = (a, r, h) => new Vector3(Math.cos(a) * r, h, Math.sin(a) * r);
  function twig(start, end, r) {
    const dir = end.subtract(start).normalize();
    const side = new Vector3(-dir.z, 0, dir.x).normalize();
    const up = Vector3.Cross(dir, side);
    const first = data.positions.length / 3;
    for (let i = 0; i <= 4; i++) {
      const angle = Math.PI * 0.5 * i;
      const n = side.scale(Math.cos(angle)).add(up.scale(Math.sin(angle)));
      for (const t of [0, 1]) {
        const p = Vector3.Lerp(start, end, t).add(n.scale(t ? r * 0.43 : r));
        data.positions.push(p.x, p.y, p.z);
        data.normals.push(n.x, n.y, n.z);
        data.uvs.push(0.25 * i, t * 0.5);
      }
      const j = first + 2 * i;
      if (i < 4) data.indices.push(j, j + 2, j + 1, j + 1, j + 2, j + 3);
    }
  }
  if (street) rootCollar(data);
  for (let arm = 0; arm < 5; arm++) {
    const a = arm * 2.4;
    for (const side of [-1, 1]) {
      const h = 0.71 + arm * 0.031;
      const angle = a + (side < 0 ? -0.54 : -0.17);
      const base = point(angle, side < 0 ? 0.74 : 0.7, side < 0 ? h : h - 0.045);
      const fork = point(angle + 0.09 * Math.sin(arm), 0.89, h + 0.022 * side);
      twig(base, fork, 0.0072);
      const leader = point(angle - 0.15, 1.04, h + 0.064);
      twig(fork, leader, 0.0042);
      // Fine side branches split off the outer leader, leaving the
      // interior of the fork open. Only the near prototype pays for them.
      twig(Vector3.Lerp(fork, leader, 0.47), point(angle - 0.27, 1.01, h + 0.041), 0.0021);
      twig(leader, point(angle - 0.12, 1.12, h + 0.093), 0.0019);
      if (district) {
        const lateral = point(angle + 0.28, 0.92, h - 0.044);
        twig(Vector3.Lerp(base, fork, 0.69), lateral, 0.0041);
        twig(lateral, point(angle + 0.34, 1.04, h + 0.01), 0.0024);
        twig(lateral, point(angle + 0.18, 0.996, h - 0.087), 0.0019);
      }
      twig(fork, point(angle + 0.19, 1.1, h - 0.009), 0.0027);
    }
  }
}

// Follow each of the source crown's forks in both LODs. Split the exposed
// tufts into a pair of folded sprays with a shared stem and diverging tips.
// Preserve the survey's clearance, LiDAR apex and elliptical footprint.
function foliage(data, spray, near, study, district) {
  const p = data.positions,
    col = data.colors;
  function constrain(j) {
    const scale = Math.max(1, Math.hypot(p[j], p[j + 2]));
    p[j] /= scale;
    p[j + 2] /= scale;
    p[j + 1] = Math.min(1, Math.max(-1, p[j + 1]));
  }
  for (let i = 0; i < spray.count; i++) {
    const x = spray.getX(i),
      y = spray.getY(i),
      z = spray.getZ(i);
    const r = Math.hypot(x, z),
      bud = Math.sin(13 * x + 11 * z + 7 * y);
    const j = 3 * i;
    // Widen around each branch pivot, inside the surveyed crown envelope.
    const spread = 1.16 + 0.07 * bud;
    p[j] = x + (p[j] - x) * spread;
    p[j + 2] = z + (p[j + 2] - z) * spread;
    p[j + 1] = y + (p[j + 1] - y) * 1.09;
    p[j] += 0.09 * x * bud;
    p[j + 2] += 0.09 * z * bud;
    p[j + 1] += 0.1 * bud - 0.11 * r * r - 0.27 * (x * (p[j] - x) + z * (p[j + 2] - z));
    constrain(j);
    const tip = 0.5 + 0.5 * p[j + 1];
    // Shield inner sprays without flattening the sunlit perimeter.
    const exposure = Math.min(1, 0.75 * r + 0.65 * tip);
    const sunward = Math.sin(5.2 * x - 3.6 * z + 2.1 * y);
    const light = 0.41 + 0.45 * tip + 0.43 * exposure + 0.11 * bud + 0.11 * sunward;
    // Blend card normals toward the envelope so clustered sprays share a
    // diffuse gradient without losing their folded highlights.
    const envelope = new Vector3(x, y + 0.32, z).normalize();
    const n = Vector3.Lerp(Vector3.FromArray(data.normals, j), envelope, 0.37).normalize();
    n.toArray(data.normals, j);
    col[i * 4] *= light * (1.04 + 0.21 * tip);
    col[i * 4 + 1] *= light;
    col[i * 4 + 2] *= light * (1.12 - 0.07 * tip);
    if (!near || r < 0.35 || (i && spray.getX(i - 1) === x && spray.getZ(i - 1) === z)) continue;
    // Curl a hanging cluster below exposed tips. Sample one in three
    // fans, leaving holes between boughs. Share the original leaf atlas,
    // wind deformation and measured crown bounds.
    if (study && r > 0.59 && bud > 0.5) {
      const start = p.length / 3;
      const span = 0.18 + 0.064 * Math.cos(18 * z);
      for (const u of [-1, 0, 1]) {
        for (const v of [0, 1]) {
          const reach = 0.91 + 0.15 * v - 0.063 * u * u;
          p.push(
            x * reach - (z / r) * span * u,
            p[j + 1] + 0.05 - v * (0.31 + 0.09 * bud) + u * 0.08,
            z * reach + (x / r) * span * u
          );
          constrain(p.length - 3);
          const axis = new Vector3(x - 0.41 * u * z, 0.45 - 0.32 * v, z + 0.41 * u * x).normalize();
          data.normals.push(axis.x, axis.y, axis.z);
          data.uvs.push(0.5 + 0.5 * u, 1 - v);
          const tone = light * (1.14 - 0.35 * v);
          col.push(tone * 1.15, tone, tone * 0.9, 1);
        }
        const k = start + 2 * (u + 1);
        if (u < 1) data.indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    // Pendant side shoots out of the original fork, with a folded ridge
    // and two drooping tips. They share the wind weights and leaf atlas.
    if (district && r > 0.46 && bud < 0.38) {
      const anchor = p.length / 3;
      const side = sunward < 0 ? -1 : 1;
      for (const t of [0, 0.55, 1]) {
        for (const edge of [-1, 1]) {
          const radial = 0.92 + t * 0.16 + (edge * (0.17 - 0.04 * t)) / r;
          const offset = side * (0.31 * t + 0.11 * bud);
          p.push(x * radial - z * offset, y - 0.05 - 0.27 * t * t + edge * 0.06, z * radial + x * offset);
          constrain(p.length - 3);
          const normal = new Vector3(x - side * z * t, 0.63 - 0.77 * t, z + side * x * t).normalize();
          data.normals.push(normal.x, normal.y, normal.z);
          data.uvs.push(0.5 + 0.5 * edge, t);
          const tint = light * (0.71 + 0.22 * t + 0.08 * edge);
          col.push(tint * 1.08, tint, tint * 0.95, 1);
        }
      }
      for (const k of [anchor, anchor + 2]) data.indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const first = p.length / 3;
    const h = y + 0.1 * bud - 0.11 * r * r;
    // Grow along the fork instead of rounding every cluster to the
    // same radius. Keep small gaps between adjacent outer fans.
    const size = 0.202 + 0.05 * bud + 0.047 * Math.sin(9 * z - 6 * x);
    const curl = 0.062 * Math.sin(17 * y - 8 * x + 9 * z);
    const normal = new Vector3(x, h + 0.32, z).normalize();
    // A curved ridge lifts the outer fan, exposing the warm tips. Local
    // lighting normals follow the branch, avoiding flat, dark undersides.
    for (const u of [-1, 0, 1]) {
      for (const v of [-1, 1]) {
        const reach = 1 + 0.09 * bud + (size * (v + 0.51)) / r;
        const lift = size * (0.6 - 0.73 * Math.abs(u) + 0.22 * u * bud - 0.52 * v + u * curl * 4);
        p.push(x * reach - (u * z * size) / r, h + lift, z * reach + (u * x * size) / r);
        constrain(p.length - 3);
        const folded = new Vector3(
          normal.x - (0.39 * u * z) / r,
          normal.y + 0.23 * v,
          normal.z + (0.39 * u * x) / r
        ).normalize();
        data.normals.push(folded.x, folded.y, folded.z);
        data.uvs.push(0.5 + 0.5 * u, 0.5 + 0.5 * v);
        const tint = light * (1 + 0.23 * v + curl);
        col.push(tint * 1.21, tint, tint * 0.84, 1);
      }
      const j = first + (u + 1) * 2;
      if (u < 1) data.indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
    }
  }
}

// The folded fronds in palms.js have a spine and two sides per station.
// Distant palms retain every rachis, but sample fewer stations along it.
function palmLod(data) {
  const count = data.positions.length / 3;
  for (let i = 0; i < count; i += 27) {
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 2; k++) {
        const a = i + 9 * j + k;
        data.indices.push(a, a + 1, a + 9, a + 1, a + 10, a + 9);
      }
    }
  }
}

export function plantData(source, near, study = false, district = false, street = false) {
  const geo = source.geometry;
  const { position, normal, uv, color, spray } = geo.attributes;
  const data = new VertexData();
  data.positions = Array.from(position.array);
  data.normals = Array.from(normal.array);
  data.uvs = Array.from(uv.array);
  if (source.name === 'palm-crowns' && !near && position.count % 27 === 0) {
    data.indices = [];
    palmLod(data);
  } else data.indices = Array.from(geo.index.array);
  if (color) {
    data.colors = [];
    for (let i = 0; i < position.count; i++) data.colors.push(color.getX(i), color.getY(i), color.getZ(i), 1);
  }
  if (source.name === 'tree-trunks' && near) shoots(data, district, street);
  if (spray) {
    foliage(data, spray, near, study, district);
    if (street) lowerCrown(data, near);
  }
  for (const field of ['positions', 'normals', 'uvs', 'colors']) {
    if (data[field]) data[field] = Float32Array.from(data[field]);
  }
  data.indices = Uint32Array.from(data.indices);
  return data;
}

// Move one shared near prototype per shape, not every stem instance. Both
// passes and the planar reflection then see the same swaying branch tips.
// Precompute the spatial sine coefficients for a gust and a faster flutter.
function wind(mesh, data, palm, phase) {
  const rest = data.positions.slice(),
    current = data.positions;
  const waves = new Float32Array((rest.length / 3) * 4);
  for (let j = 0, i = 0; j < rest.length; j += 3, i++) {
    const x = rest[j],
      y = rest[j + 1],
      z = rest[j + 2];
    const exposure = Math.min(1, Math.hypot(x, y, z));
    const flex = palm ? data.uvs[2 * i + 1] ** 2 : (0.49 + 0.46 * y) * exposure;
    const a = phase + 0.94 * x + 0.4 * y + 0.73 * z;
    const b = phase + 3.4 * x - 1.95 * y + 2.6 * z;
    const amplitude = flex * (palm ? 0.041 : 0.023);
    waves.set(
      [
        Math.sin(a) * amplitude,
        Math.cos(a) * amplitude,
        Math.sin(b) * amplitude * 0.29,
        Math.cos(b) * amplitude * 0.29,
      ],
      4 * i
    );
  }
  let last;
  return (clock) => {
    if (!mesh.isEnabled() || last === clock) return;
    last = clock;
    const surge = 0.81 + 0.26 * Math.sin(0.63 * clock + phase) + 0.16 * Math.sin(0.31 * clock);
    const c = Math.cos(1.44 * clock),
      s = Math.sin(1.44 * clock);
    const fastC = Math.cos(3.67 * clock),
      fastS = Math.sin(3.67 * clock);
    for (let j = 0, k = 0; j < rest.length; j += 3, k += 4) {
      const gust = surge * (waves[k] * c + waves[k + 1] * s);
      const pulse = waves[k + 2] * fastC + waves[k + 3] * fastS;
      current[j] = rest[j] + gust + pulse;
      current[j + 1] = rest[j + 1] + 0.39 * gust - pulse;
      current[j + 2] = rest[j + 2] + 0.41 * gust + 0.5 * pulse;
    }
    mesh.updateVerticesData('position', current);
  };
}

function finish(source, scene, texture, near) {
  const mat = new PBRMaterial(source.name || 'palm-skirt', scene);
  const m = source.material;
  mat.albedoColor = new Color3(m.color.r, m.color.g, m.color.b);
  mat.backFaceCulling = false;
  mat.roughness = m.roughness;
  mat.metallic = 0;
  if (m.map) mat.albedoTexture = texture(m.map.image);
  if (m.alphaTest) {
    mat.albedoTexture.hasAlpha = true;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    mat.alphaCutOff = near ? Math.max(0.26, m.alphaTest * 0.88) : 0.28;
    mat.metallicF0Factor = 0.46;
    mat.twoSidedLighting = true;
    // Balance the diffuse tint of both sides of the leaf cards.
    mat.albedoColor.multiplyInPlace(new Color3(1.13, 1.04, 1.12));
  }
  if (source.name === 'palm-trunks') mat.albedoTexture.vScale = m.map.repeat.y;
  if (source.name === 'tree-trunks' && near && m.normalMap) {
    mat.bumpTexture = texture(m.normalMap.image);
    mat.bumpTexture.gammaSpace = false;
    mat.bumpTexture.level = 0.61;
    if (m.aoMap) {
      mat.ambientTexture = texture(m.aoMap.image);
      mat.ambientTexture.gammaSpace = false;
      mat.ambientTextureStrength = 0.74;
    }
    if (m.roughnessMap) {
      mat.metallicTexture = texture(m.roughnessMap.image);
      mat.metallicTexture.gammaSpace = false;
      mat.useRoughnessFromMetallicTextureAlpha = false;
      mat.useRoughnessFromMetallicTextureGreen = true;
    }
  }
  return mat;
}

// Smooth each cluster against its ellipsoidal envelope. The prototypes
// share local space in both LODs, so the transmitted tint does not pop.
export function lightCrown({ positions, normals, colors }, layered = false) {
  for (let j = 0, i = 0; j < positions.length; j += 3, i += 4) {
    const x = positions[j],
      y = positions[j + 1],
      z = positions[j + 2];
    const sky = Math.min(1, Math.max(0, 0.52 + 0.47 * y + 0.15 * Math.sin(4 * x - 3 * z + 2 * y)));
    const envelope = new Vector3(x, y * 0.66 + 0.62, z).normalize();
    Vector3.Lerp(Vector3.FromArray(normals, j), envelope, 0.56).normalize().toArray(normals, j);
    if (!colors) continue;
    colors[i] *= 0.67 + 0.71 * sky;
    colors[i + 1] *= 0.84 + 0.46 * sky;
    colors[i + 2] *= 1.23 - 0.38 * sky;
    if (layered) {
      const depth = Math.max(0, 1 - Math.hypot(x, y * 0.78, z));
      const shade = 1 - 0.47 * depth * (1 - 0.55 * sky);
      colors[i] *= shade * (0.79 + 0.27 * sky);
      colors[i + 1] *= shade * (0.87 + 0.18 * sky);
      colors[i + 2] *= 0.93 + 0.26 * (1 - sky);
    }
  }
}
// Preserve the trunk attachment and lower clearance. Vary the outline
// of the outer sprays continuously across shared card vertices and LODs.
export function canopyProfile(data) {
  const p = data.positions;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    const reach = Math.min(1, Math.hypot(x, z));
    const lobe = Math.sin(4 * x + 3.4 * z) * Math.cos(6 * z - 1.3 * y);
    const spread = 1 + reach * (0.13 + 0.13 * lobe);
    p[i] *= spread;
    p[i + 2] *= spread;
    p[i + 1] += reach * (0.115 * lobe + 0.13 * Math.max(y, 0));
  }
}

function batch(
  scene,
  source,
  texture,
  near,
  phase,
  study,
  block,
  district,
  street,
  trees,
  volume,
  showcase,
  models,
  trackStatic
) {
  // Both tree prototypes use the same boundary. Only change the local LOD
  // descriptor, keeping the source used for the lighting field intact.
  const lod = source.userData.instanceLOD;
  if (district && lod && source.name.startsWith('tree-')) {
    const copy = Object.create(source);
    copy.userData = { ...source.userData, instanceLOD: { ...lod, distance: Math.min(lod.distance, 64) } };
    source = copy;
  }
  const leaves = source.name.endsWith('crowns');
  const palm = source.name === 'palm-crowns';
  const data = plantData(source, near, study, district, street);
  if (showcase && leaves && !palm) canopyProfile(data);
  if (block && leaves && !palm) lightCrown(data, trees && volume);
  const mesh = new Mesh(source.name || 'palm-skirt', scene);
  data.applyToMesh(mesh, leaves && near);
  mesh.material = finish(source, scene, texture, near);
  if (study && leaves && !palm) {
    mesh.material.albedoColor.multiplyInPlace(new Color3(1.27, 1.22, 1.31));
    mesh.material.alphaCutOff *= 0.9;
  }
  if (trees && leaves) {
    new LeafLight(mesh.material, scene.getLightByName('sun'), volume);
    if (volume && !palm) mesh.material.alphaCutOff *= 0.86;
    if (showcase && !palm) {
      mesh.material.albedoColor.multiplyInPlace(new Color3(1.33, 1.29, 1.06));
      mesh.material.alphaCutOff *= 1.19;
    }
    mesh.material.albedoColor.multiplyInPlace(new Color3(0.86, 0.94, 1.09));
    mesh.material.metallicF0Factor = 0.28;
  }
  mesh.receiveShadows = true;
  const sway = leaves && near ? wind(mesh, data, palm, phase) : () => {};
  const bounds = trackStatic && localBox(mesh);
  // Capture the rigid prototype before Babylon expands bounds over all instances.
  const sunBounds = !near && source.name.startsWith('tree-') && (bounds || localBox(mesh));
  const matrices = new Float32Array(source.count * 16);
  const colors = source.instanceColor && new Float32Array(source.count * 4);
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
  shadowBatch(mesh, matrices, bounds, sunBounds);
  // Compaction reassigns slots. Static instances need their own current
  // transform as history, never the previous occupant of that slot.
  if (trackStatic) mesh.thinInstanceSetBuffer('previousMatrix', matrices, 16, false);
  if (colors) mesh.thinInstanceSetBuffer('color', colors, 4, false);
  const src = source.instanceMatrix.array;
  // Bias the upper sprays towards one side, compensating the radius
  // on that axis. Retain the surveyed height, centre and clearance.
  // The same local deformation is used on both sides of the LOD cut.
  const asymmetric = leaves && !palm ? src.slice() : src;
  if (asymmetric !== src) {
    for (let j = 0; j < src.length; j += 16) {
      const lean = 0.22 * Math.sin(0.39 * src[j + 12] - 0.93 * src[j + 14]);
      const shrink = Math.sqrt(1 - lean * lean);
      for (const axis of [0, 2]) {
        asymmetric[j + 4 + axis] += lean * src[j + axis];
        asymmetric[j + axis] *= shrink;
      }
    }
  }
  const split = source.userData.instanceLOD?.distance ?? (palm ? 85 : null);
  // Source transforms are immutable. Wind updates the prototype itself.
  // Skip unchanged slots and upload only when the visible set changes.
  const replaced = !palm && source.name.startsWith('tree-') && models?.replaced(src);
  const selected = new Uint32Array(source.count);
  let previousCount = -1;
  function select(x, y, reach, view, countOnly = false) {
    let changed = false;
    let count = 0;
    for (let j = 0, i = 0; j < src.length; j += 16, i++) {
      const d2 = (src[j + 12] - x) ** 2 + (src[j + 14] + y) ** 2;
      if (replaced && replaced(i)) continue;
      if (d2 > reach * reach || (split !== null && d2 < split * split !== near)) continue;
      if (countOnly) {
        count++;
        continue;
      }
      if (bounds && view?.skip(asymmetric, j, bounds, true)) continue;
      if (count < previousCount && selected[count] === i) {
        count++;
        continue;
      }
      changed = true;
      selected[count] = i;
      const offset = 16 * count;
      matrices.set(asymmetric.subarray(j, j + 16), offset);
      matrices[offset + 12] += 116;
      matrices[offset + 13] -= 15;
      matrices[offset + 14] += 188;
      if (colors) {
        // Stable crown variation across both LODs, independent of batch order.
        const warmth = leaves ? Math.sin(src[j + 12] * 0.81 + src[j + 14] * 0.54) : 0;
        const rgb = source.instanceColor.array;
        const shade =
          street && leaves && !palm ? 0.9 + 0.14 * Math.cos(src[j + 12] * 0.29 + src[j + 14] * 0.41) : 1;
        colors[4 * count] = shade * rgb[3 * i] * (leaves ? 0.9 + 0.14 * warmth : 1);
        colors[4 * count + 1] = shade * rgb[3 * i + 1] * (leaves ? 0.94 + 0.06 * warmth : 1);
        colors[4 * count + 2] = shade * rgb[3 * i + 2] * (1 - 0.08 * warmth);
        if (trees && leaves) {
          const hue = Math.sin(src[j + 12] * 2.73 - src[j + 14] * 0.73);
          colors[4 * count] *= 1 + 0.22 * hue;
          colors[4 * count + 1] *= 1 - 0.085 * hue;
          colors[4 * count + 2] *= 1 - 0.2 * hue;
        }
        colors[4 * count + 3] = 1;
      }
      count++;
    }
    if (countOnly || (!changed && count === previousCount)) return count;
    previousCount = count;
    // Keep Babylon's instance defines when an off-screen batch empties.
    mesh.setEnabled(count > 0);
    mesh.thinInstanceCount = Math.max(1, count);
    if (count) {
      mesh.thinInstanceBufferUpdated('matrix');
      if (trackStatic) mesh.thinInstanceBufferUpdated('previousMatrix');
      if (colors) mesh.thinInstancePartialBufferUpdate('color', count, 0);
      mesh.thinInstanceRefreshBoundingInfo();
    }
    return count;
  }
  // Far prototypes have no wind updates. The camera pass can compact
  // them once, while the LOD pass still reports the full radial count.
  const countFar = !near && bounds ? (x, y, reach) => select(x, y, reach, undefined, true) : null;
  return { mesh, leaves, near, sway, select, countFar, clip: !!bounds };
}

export function grove(scene, pilot, texture) {
  const batches = [];
  pilot.crowns = pilot.instances.filter((m) => m.name === 'tree-crowns');
  const add = (src, near = true) =>
    batches.push(
      batch(
        scene,
        src,
        texture,
        near,
        batches.length * 2.4,
        pilot.riveraTrial,
        pilot.riveraBlock,
        pilot.districtStudy,
        pilot.streetStudy,
        pilot.film?.trees,
        pilot.volume,
        pilot.riveraDetail,
        pilot.riveraModels,
        pilot.trackStatic
      )
    );
  for (const src of pilot.instances) {
    if (src.name.startsWith('tree-') && src.count) add(src, src.userData.instanceLOD.near);
  }
  for (const src of palmInstances(pilot.palms)) {
    add(src);
    if (src.name === 'palm-crowns') {
      add(src, false);
      // Only retain the source transforms for the two district fields.
      pilot.crowns.push({
        name: src.name,
        userData: {},
        count: src.count,
        instanceMatrix: src.instanceMatrix,
      });
    }
  }
  return batches;
}

// Approximate light passing through thin leaves. The vertex colour carries
// the inner crown attenuation and the solar term falls to zero at night.
class LeafLight extends CityMaterial {
  constructor(material, sun, volume) {
    super(material, 'Leaf transmission', 184, {}, true, true);
    this.sun = sun;
    this.volume = volume;
  }
  getClassName() {
    return 'BuceoLeafLight';
  }
  getUniforms() {
    return { ubo: [{ name: 'leafSun', size: 4, type: 'vec4' }] };
  }
  bindForSubMesh(buffer) {
    const { direction: d, intensity } = this.sun;
    buffer.updateFloat4('leafSun', d.x, d.y, d.z, Math.max(0, intensity - 0.25));
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
      {
        let beam: vec4f =uniforms.leafSun;
        let through: f32 =pow(max(0.,dot(beam.xyz,viewDirectionW)),3.);
        let thin: f32 =smoothstep(-.35,.55,dot(normalW,beam.xyz));
        let energy: f32 =beam.w*(.043+.175*through)*thin;
        finalDiffuse+=surfaceAlbedo*vec3f(1.36,1.,.48)*energy;
        ${
          this.volume
            ? `
        // Wrap skylight onto the underside of the sprays without lifting night blacks.
        let leafWrap: f32 =smoothstep(-.86,.41,normalW.y)*(1.-smoothstep(.1,.83,-dot(normalW,beam.xyz)));
        finalDiffuse+=surfaceAlbedo*vec3f(.064,.093,.081)*leafWrap*min(beam.w,2.);
        `
            : ''
        }
      }`,
    };
  }
}
