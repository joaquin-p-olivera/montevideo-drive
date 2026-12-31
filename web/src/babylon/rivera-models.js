import { shadowBatch } from './cascade-culling.js';
import { LoadAssetContainerAsync, Matrix, Quaternion, Vector3, VertexBuffer } from '@babylonjs/core';

import { localBox } from './instance-view.js';
import { fitTreePart, treeFoot } from './rivera-tree-fit.js';
import { CityMaterial } from './city-material.js';

export class CanopyWind extends CityMaterial {
  constructor(mat, center = 10.5) {
    super(mat, 'Rivera breeze', 181, {}, true, true);
    this.center = center;
    this.time = 0;
  }

  getClassName() {
    return 'RiveraBreeze';
  }
  getUniforms() {
    return {
      ubo: [
        { name: 'breezeField', size: 2, type: 'vec2' },
        { name: 'leafSun', size: 4, type: 'vec4' },
      ],
    };
  }
  bindForSubMesh(buffer) {
    buffer.updateFloat2('breezeField', this.time, this.center);
    const source = this.sun;
    if (!source) return buffer.updateFloat4('leafSun', 0, 1, 0, 0);
    const [x, y, z] = source.axis;
    buffer.updateFloat4('leafSun', x, y, z, source.day * Math.min(1, source.sun / 3.2));
  }
  chunks(stage) {
    if (stage === 'fragment')
      return {
        CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
      {
        let beam: vec4f = uniforms.leafSun;
        // Approximate light crossing the leaf rather than a specular glint
        // on its underside. Retain the lighting contrast of shaded branches.
        let thin: f32 = max(0.,-dot(normalW,beam.xyz));
        let halo: f32 = pow(max(0.,dot(-viewDirectionW,beam.xyz)),3.);
        let throughLeaf: f32 = beam.w*(.18+.82*thin)*(.31+.85*halo);
        let green: vec3f = surfaceAlbedo * vec3f(1.28,1.07,.62);
        finalDiffuse += green*throughLeaf;
        #ifdef REFLECTION
        finalIrradiance*=vec3f(1.03,1.12,1.);
        #endif
      }`,
      };
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_UPDATE_POSITION: `
     // Bend the card normals around the crown rather than lighting each
     // photograph as a single flat sheet.
     #ifdef NORMAL
     let outward: vec3f = normalize(vec3f(positionUpdated.x,positionUpdated.y-uniforms.breezeField.y,positionUpdated.z)+vec3f(.001));
     normalUpdated=normalize(normalUpdated+.60*outward);
     #endif
     let phase: f32 = dot(positionUpdated.xz,vec2f(.62,.85));
     let flutter: f32 = sin(phase+uniforms.breezeField.x*1.74)+.32*sin(phase*2.4+uniforms.breezeField.x*3.);
     positionUpdated.x+=.084*flutter*smoothstep(4.,uniforms.breezeField.y+4.5,positionUpdated.y);
     `,
      };
  }
}

const key = (x, y) => Math.round(100 * x) * 1000000 + Math.round(100 * y);

// Use the post-pruning inventory. Never add a tree to the carriageway or
// bring back a specimen removed for signal clearance.
export function riveraTrees(stands) {
  return stands
    .filter(
      ([x, y, , h, r, kind]) =>
        Math.hypot(x + 105, y - 182) < 52 && r >= 2.4 && h >= 7 && h <= 16 && kind !== 'Casuarina'
    )
    .sort(([x, y], [u, v]) => Math.hypot(x + 105, y - 182) - Math.hypot(u + 105, v - 182))
    .slice(0, 8);
}

function pose(x, y, z, yaw, w, h = w) {
  return Matrix.Compose(
    new Vector3(w, h, w),
    Quaternion.RotationYawPitchRoll(yaw, 0, 0),
    new Vector3(x + 116, z - 15, 188 - y)
  );
}

export function terrace(ground) {
  // Same shop coordinates and corrected paving grade as addRetailCorner.
  function place(u, d, angle, scale) {
    const s = 94 + d,
      t = u - 29;
    const x = -33.72234 - 0.59271852 * s + 0.80540968 * t;
    const y = 116.12997 + 0.80540968 * s + 0.59271852 * t;
    return {
      x,
      y,
      matrix: pose(x, y, ground.heightAt(x, y) + 0.029, Math.atan2(0.59271852, 0.80540968) + angle, scale),
    };
  }
  return {
    terrace: [place(-1.42, 0.88, 1.51, 1), place(0.75, 0.89, 1.67, 1)],
    planter: [
      place(-2.97, 0.62, 1.5, 1.34),
      place(-0.36, 0.46, 0.4, 0.94),
      place(8.27, 0.5, 3.2, 1.16),
      place(17.86, 0.64, 2.2, 1.5),
      place(18.53, -3.7, 0.9, 1.2),
    ],
  };
}

export function inventory(stands, ground, fitted) {
  // Keep the district crown and trunk transforms for irradiance and contact
  // baking. Only suppress the rendering of replaced trees, in every LOD.
  const fixed = new Set(fitted?.filter((site) => site.family === 'trees').map(({ x, y }) => key(x, y)));
  const trees = riveraTrees(stands)
    .filter(([x, y]) => !fixed.has(key(x, y)))
    .map(([x, y, z, h, r]) => ({
      x,
      y,
      matrix: pose(x, y, z - 0.17, x * 2.399 + y * 0.17, r / 12.9, (h + 0.17) / 19.55),
    }));
  const index = new Map(trees.map((site, i) => [key(site.x, site.y), i]));
  let active = 0;
  return {
    sites: { jacaranda: trees, ...terrace(ground) },
    replaced(src) {
      const slots = new Uint16Array(src.length / 16);
      for (let i = 0; i < slots.length; i++) {
        const id = key(src[16 * i + 12], -src[16 * i + 14]);
        if (fixed.has(id)) slots[i] = 256;
        const slot = index.get(id);
        if (slot !== undefined) slots[i] = 1 << slot;
      }
      return (i) => !!(slots[i] & (active | 256));
    },
    select(x, y) {
      for (const [i, t] of trees.entries()) {
        const bit = 1 << i;
        if (Math.hypot(t.x - x, t.y - y) < (active & bit ? 34 : 30)) active |= bit;
        else active &= ~bit;
      }
      return active;
    },
  };
}

function layer(meshes, sites, trackStatic) {
  const bounds = trackStatic && meshes.map(localBox);
  const transforms = new Float32Array(sites.length * 16);
  for (const mesh of meshes) {
    mesh.parent = null;
    mesh.receiveShadows = true;
    mesh.setEnabled(false);
    mesh.thinInstanceSetBuffer('matrix', transforms, 16, false);
    if (bounds) shadowBatch(mesh, transforms, bounds[meshes.indexOf(mesh)]);
    if (trackStatic) mesh.thinInstanceSetBuffer('previousMatrix', transforms, 16, false);
  }
  let previous = -1,
    requested = 0;
  // Keep the trunk and canopy together. A culled slot may be restored on
  // a camera turn even when no new distance selection has taken place.
  return (mask = requested, view) => {
    requested = mask;
    if (bounds && view)
      for (let i = 0; i < sites.length; i++) {
        if (mask & (1 << i) && bounds.every((box) => view.skip(sites[i].matrix.m, 0, box, true, true)))
          mask &= ~(1 << i);
      }
    if (previous === mask) return;
    previous = mask;
    let count = 0;
    for (const [i, site] of sites.entries())
      if (mask & (1 << i)) site.matrix.copyToArray(transforms, count++ * 16);
    for (const mesh of meshes) {
      mesh.setEnabled(count > 0);
      if (count) {
        mesh.thinInstanceCount = count;
        mesh.thinInstanceBufferUpdated('matrix');
        if (trackStatic) mesh.thinInstanceBufferUpdated('previousMatrix');
        mesh.thinInstanceRefreshBoundingInfo();
      }
    }
  };
}

export async function installRivera(scene, pilot) {
  const pack = await LoadAssetContainerAsync('./models/buceo/rivera/street.glb', scene, {
    pluginExtension: '.glb',
  });
  try {
    const supply = inventory(pilot.riveraStands, pilot.ground, pilot.blockSites);
    const layers = {};
    let triangles = 0,
      wind;
    for (const [name, sites] of Object.entries(supply.sites)) {
      const meshes = pack.meshes.filter((m) => m.getTotalVertices() && m.name.startsWith(name));
      if (meshes.length !== (name === 'jacaranda' ? 3 : 2) || !sites.length)
        throw Error('Incomplete Rivera model: ' + name);
      for (const mesh of meshes) {
        mesh.material.metallicF0Factor = 0.36;
        if (name === 'jacaranda') {
          if (mesh.material.name === 'jacaranda_tree_leaves') {
            wind = new CanopyWind(mesh.material);
            mesh.material.twoSidedLighting = true;
            mesh.material.enableSpecularAntiAliasing = true;
          }
          const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
          const colors = fitTreePart(positions, mesh.material.name);
          if (mesh.material.name === 'jacaranda_tree_trunk') {
            const data = {
              positions: Array.from(positions),
              colors: Array.from(colors),
              normals: Array.from(mesh.getVerticesData(VertexBuffer.NormalKind)),
              uvs: Array.from(mesh.getVerticesData(VertexBuffer.UVKind)),
              indices: Array.from(mesh.getIndices()),
            };
            treeFoot(data);
            mesh.setVerticesData(VertexBuffer.PositionKind, data.positions);
            mesh.setVerticesData(VertexBuffer.NormalKind, data.normals);
            mesh.setVerticesData(VertexBuffer.UVKind, data.uvs);
            mesh.setVerticesData(VertexBuffer.ColorKind, data.colors);
            mesh.setIndices(data.indices);
          } else {
            mesh.setVerticesData(VertexBuffer.PositionKind, positions);
            if (colors) mesh.setVerticesData(VertexBuffer.ColorKind, colors);
          }
        }
        triangles += mesh.getTotalIndices() / 3;
      }
      layers[name] = layer(meshes, sites, pilot.trackStatic);
    }
    if (!wind) throw Error('Missing Rivera leaf material');
    pack.addAllToScene();
    let activeTrees = 0,
      street = false;
    return {
      replaced: supply.replaced,
      submit(view) {
        layers.jacaranda(undefined, view);
        layers.terrace(undefined, view);
        layers.planter(undefined, view);
      },
      samples: () => pack.meshes.filter((mesh) => mesh.hasThinInstances),
      illuminate(sun) {
        wind.sun = sun;
      },
      sway(clock) {
        wind.time = clock;
      },
      select(x, y) {
        const mask = supply.select(x, y);
        layers.jacaranda(mask);
        activeTrees = supply.sites.jacaranda.filter((_, i) => mask & (1 << i)).length;
        street = Math.hypot(x + 106, y - 181) < (street ? 78 : 68);
        layers.terrace(street ? 3 : 0);
        layers.planter(street ? 31 : 0);
        return activeTrees;
      },
      stats: () => ({ triangles, activeTrees, terraces: street ? 2 : 0, planters: street ? 5 : 0 }),
    };
  } catch (error) {
    pack.dispose();
    throw error;
  }
}
