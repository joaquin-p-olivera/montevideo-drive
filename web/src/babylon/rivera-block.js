import { shadowBatch } from './cascade-culling.js';
import { localBox } from './instance-view.js';
import { prefetchKits, installKits, releaseUnusedMaps } from './kit-textures.js';
import { Matrix, Quaternion, Vector3, VertexBuffer } from '@babylonjs/core';

import { CanopyWind } from './rivera-models.js';

const distances = {
  apartments: [32, 78, 260],
  windows: [18, 42, 156],
  entrances: [16, 44, 156],
  balconies: [22, 54, 156],
  trees: [26, 62, 210],
  bins: [14, 36, 105],
  stops: [24, 62, 195],
};

// Use a wider exit radius so the same pane and frame stay together when
// the camera moves back and forth at the edge of a tier.
export function detailAt(family, distance, previous = 3) {
  const bands = distances[family];
  for (let i = 0; i < bands.length; i++) {
    if (distance < bands[i] + (previous <= i ? 5 : 0)) return i;
  }
  return 3;
}

export function blockTransform({ x, y, z, scale, yaw }) {
  return Matrix.Compose(
    new Vector3(...scale),
    Quaternion.RotationYawPitchRoll(yaw, 0, 0),
    new Vector3(x + 116, z - 15, 188 - y)
  );
}

// These models were authored in survey orientation. Match the pruned
// positions rather than relying on the order of props.json.
const streetTrees = [
  [-80.44, 187.66, 'Fresno americano', 'tree-273', 10.4, 4.46, 5.5],
  [-84.17, 192.7, 'Fresno americano', 'tree-297', 10.1, 3.53, 5.3],
  [-203.27, 121.72, 'Tipa', 'tree-172', 13.4, 6.4, 6.5],
];

export function blockTrees(stands, sites) {
  if (!sites) return;
  for (const [x, y, z, height, radius, species, clearance] of stands) {
    if (clearance >= height - 1) continue;
    const match = streetTrees.find(([u, v, kind]) => species === kind && Math.hypot(x - u, y - v) < 0.025);
    if (!match) continue;
    const [, , , model, tip, fork, spread] = match;
    const width = radius / spread;
    sites.push({
      family: 'trees',
      model,
      x,
      y,
      z: z - 0.07,
      yaw: 0,
      scale: [width, (height + 0.07) / tip, width],
      tip,
      fork,
      clearance: ((clearance + 0.07) * tip) / (height + 0.07),
    });
  }
}

// Map wood and leaf positions through the same piecewise linear curve.
// The lowest card clears the approach sightline and the crown tip stays put.
export function pruneCrown(mesh, { tip, fork, clearance }) {
  if (!(clearance > fork)) return;
  const p = mesh.getVerticesData(VertexBuffer.PositionKind, true, true);
  const n = mesh.getVerticesData(VertexBuffer.NormalKind, true, true);
  for (let i = 1; i < p.length; i += 3) {
    const slope = p[i] < fork ? clearance / fork : (tip - clearance) / (tip - fork);
    p[i] = clearance + (p[i] - fork) * slope;
    n[i] /= slope;
    const length = Math.hypot(n[i - 1], n[i], n[i + 1]) || 1;
    for (let j = i - 1; j <= i + 1; j++) n[j] /= length;
  }
  mesh.setVerticesData(VertexBuffer.PositionKind, p);
  mesh.setVerticesData(VertexBuffer.NormalKind, n);
}

export function blockContainers(items, sites) {
  if (!sites) return items;
  const skins = ['clean', 'marked', 'steel'];
  return items.filter(([x, y, z, yaw]) => {
    if (Math.hypot(x + 90, y - 178) > 100) return true;
    const index = Math.abs(Math.round(100 * x) + Math.round(100 * y)) % skins.length;
    sites.push({ family: 'bins', model: skins[index], x, y, z, yaw, scale: [1, 1, 1] });
    return false;
  });
}

function finish(material) {
  if (material.name === 'Pane') {
    material.albedoTexture = null;
    material.metallicTexture = null;
    material.albedoColor.set(0.14, 0.21, 0.24);
    material.metallic = 0.15;
    material.roughness = 0.19;
    material.alpha = 0.34;
  } else {
    // The glTF loader already assigns the packed G roughness / B metal
    // and the tangent normal in linear space. Keep the atlas UVs intact.
    if (material.bumpTexture) material.bumpTexture.level = 0.74;
    material.enableSpecularAntiAliasing = true;
    material.metallicF0Factor = 0.56;
  }
  for (const map of material.getActiveTextures()) map.anisotropicFilteringLevel = 4;
  return material;
}

function layer(kit, shadow, finishes, sites, lod, trackStatic) {
  const { family, model } = sites[0];
  const parts = kit.meshes.filter((mesh) => mesh.getTotalVertices());
  const matrices = new Float32Array(sites.length * 16);
  let triangles = 0;
  // Capture individual local bounds before Babylon expands them across
  // instances. Keep every part of a kit when any part can reach the view.
  const bounds = trackStatic ? [] : null;
  const selected = trackStatic && new Uint32Array(sites.length);
  kit.addAllToScene();
  for (const mesh of parts) {
    // Each source has a single identity node in our right-handed scene.
    mesh.parent = null;
    if (family === 'trees') pruneCrown(mesh, sites[0]);
    mesh.setEnabled(false);
    mesh.isPickable = false;
    const source = mesh.material;
    const key = family + '/' + source.name;
    if (!finishes.has(key)) finishes.set(key, finish(source));
    mesh.material = finishes.get(key);
    if (mesh.material !== source) source.dispose();
    mesh.name = model + ' ' + source.name + ' ' + lod;
    mesh.receiveShadows = source.name !== 'Pane';
    if (mesh.receiveShadows && lod < 2) shadow.addShadowCaster(mesh, false);
    if (bounds) {
      mesh.refreshBoundingInfo();
      bounds.push(localBox(mesh));
    }
    mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
    if (bounds) shadowBatch(mesh, matrices, bounds.at(-1));
    // These sites never move. Babylon otherwise creates previousWorld
    // after the first draw, compiling another pipeline on first sight and
    // attributing motion to a different site when a tier is repacked.
    if (trackStatic) mesh.thinInstanceSetBuffer('previousMatrix', matrices, 16, false);
    triangles += mesh.getTotalIndices() / 3;
  }
  releaseUnusedMaps(kit);
  return {
    triangles,
    meshes: parts,
    parts: parts.length,
    count: 0,
    update(view) {
      let count = 0,
        changed = false;
      for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        if (site.lod !== lod) continue;
        if (bounds && view && bounds.every((box) => view.skip(site.matrix.m, 0, box, lod < 2, true)))
          continue;
        if (!selected || count >= this.count || selected[count] !== i) {
          if (selected) selected[count] = i;
          site.matrix.copyToArray(matrices, 16 * count);
          changed = true;
        }
        count++;
      }
      if (!changed && count === this.count) return;
      this.count = count;
      for (const mesh of parts) {
        mesh.setEnabled(count > 0);
        if (!count) continue;
        mesh.thinInstanceCount = count;
        mesh.thinInstanceBufferUpdated('matrix');
        if (trackStatic) mesh.thinInstanceBufferUpdated('previousMatrix');
        mesh.thinInstanceRefreshBoundingInfo();
      }
    },
  };
}

export function preloadBlock(placements) {
  const families = new Set(placements.map((site) => site.family + '/' + site.model));
  return prefetchKits([...families].flatMap((key) => [0, 1, 2].map((lod) => key + '-' + lod + '.glb')));
}

export async function installBlock(scene, shadow, placements, trackStatic = false, load, timeline) {
  const groups = new Map();
  const finishes = new Map();
  for (const site of placements) {
    const key = site.family + '/' + site.model;
    if (!groups.has(key)) groups.set(key, { sites: [], layers: [] });
    groups.get(key).sites.push({ ...site, matrix: blockTransform(site), lod: 3 });
  }
  let residentTriangles = 0;
  const jobs = [];
  for (const [key, group] of groups) {
    for (let lod = 0; lod < 3; lod++) jobs.push({ group, lod, file: key + '-' + lod + '.glb' });
  }
  await installKits(
    scene,
    jobs.map((job) => job.file),
    (kit, index) => {
      const { group, lod } = jobs[index];
      const batch = layer(kit, shadow, finishes, group.sites, lod, trackStatic);
      residentTriangles += batch.triangles;
      group.layers.push(batch);
    },
    load,
    timeline
  );
  const leaves = finishes.get('trees/Sprays');
  if (leaves) {
    leaves.twoSidedLighting = true;
    leaves.useAlphaFromAlbedoTexture = true;
  }
  const breeze = leaves && new CanopyWind(leaves, 7.4);
  return {
    // One real thin-instance draw per material and vertex layout. Use the
    // lightest existing tier without touching the distances or GPU buffers.
    samples() {
      const variants = new Map();
      for (const { layers } of groups.values()) {
        for (const { meshes } of layers)
          for (const mesh of meshes) {
            const key = mesh.material.uniqueId + '/' + mesh.geometry.getVerticesDataKinds().join(',');
            const other = variants.get(key);
            if (!other || mesh.getTotalIndices() < other.getTotalIndices()) variants.set(key, mesh);
          }
      }
      return [...variants.values()];
    },
    walls: [...finishes].filter(([name]) => name.endsWith('/Shell')).map(([, mat]) => mat),
    sway(clock) {
      if (breeze) breeze.time = clock;
    },
    illuminate(sun) {
      if (breeze) breeze.sun = sun;
    },
    submit(view) {
      if (!trackStatic) return;
      for (const { layers } of groups.values()) for (const batch of layers) batch.update(view);
    },
    select(x, y, defer = false) {
      for (const { sites, layers } of groups.values()) {
        let dirty = false;
        for (const site of sites) {
          const lod = detailAt(site.family, Math.hypot(x - site.x, y - site.y), site.lod);
          if (lod !== site.lod) dirty = true;
          site.lod = lod;
        }
        if (dirty && !defer) for (const batch of layers) batch.update();
      }
    },
    stats() {
      const tiers = [0, 0, 0];
      let triangles = 0,
        batches = 0;
      for (const { layers } of groups.values()) {
        layers.forEach((batch, lod) => {
          tiers[lod] += batch.count;
          triangles += batch.triangles * batch.count;
          if (batch.count) batches += batch.parts;
        });
      }
      return {
        sites: placements.length,
        materials: finishes.size,
        residentTriangles,
        tiers,
        triangles,
        batches,
      };
    },
  };
}
