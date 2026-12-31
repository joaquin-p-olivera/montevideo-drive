import { localBox } from './instance-view.js';
import { shadowBatch } from './cascade-culling.js';
import { Apartment, openingMetrics, MineralFinish } from './apartment.js';
import '@babylonjs/loaders/glTF/2.0/Extensions/ExtrasAsMetadata.js';
import { LoadAssetContainerAsync, Matrix, PBRMaterial, Texture, VertexBuffer } from '@babylonjs/core';

const base = './models/buceo/rivera/';
const sites = {
  diamantis725: [-98, 246],
  diamantis606: [-64, 265],
  diamantis568: [-29, 283],
  mural: [-117, 171],
};

// Switch at different distances on approach and departure. The original
// survey walls remain behind both overlays, including when a GLB fails.
export function frontageRange(site, fine, active, x, y) {
  const [a, b] = sites[site];
  // Select each 40 m tower independently, including its far return.
  const radius = site === 'mural' ? (fine ? 52 : 85) : fine ? 72 : 154;
  return Math.hypot(x - a, y - b) < radius + (active ? 9 : 0);
}

function finishes(scene, district) {
  // Borrow the already composited 2K masonry from the district. Do not
  // change the strength, orientation or lifecycle of those shared maps.
  const shared = new Map();
  for (const [name, key] of [
    ['Rivera brick', 'brick'],
    ['Rivera stucco', 'plaster'],
  ]) {
    const source = district.get(key);
    if (source?.albedoTexture && source.bumpTexture) shared.set(name, source);
  }
  const maps = new Map();
  function image(url, linear = false) {
    if (!maps.has(url)) {
      // The Blender GLB already has glTF's top-left texture convention.
      const map = new Texture(url, scene, false, false);
      map.gammaSpace = !linear;
      map.anisotropicFilteringLevel = 4;
      maps.set(url, map);
    }
    return maps.get(url);
  }
  const indirect = image(base + 'frontages-light.png', true);
  indirect.coordinatesIndex = 1;
  indirect.wrapU = indirect.wrapV = Texture.CLAMP_ADDRESSMODE;
  const scans = {
    stone: 'concrete_pavement',
    stucco: 'clay_plaster',
    brick: 'brick_wall_02',
  };
  function apply(mat) {
    const kind = mat.name.slice('Rivera '.length);
    mat.forceIrradianceInFragment = true;
    mat.albedoColor.set(1, 1, 1);
    mat.metallic = 0;
    mat.roughness = 0.84;
    const balcony = kind === 'towerGlass' || kind === 'rail';
    mat.backFaceCulling = kind !== 'glass' && !balcony;
    if (scans[kind]) {
      const scan = scans[kind];
      const existing = shared.get(mat.name);
      if (existing) {
        mat.albedoTexture = existing.albedoTexture;
        mat.bumpTexture = existing.bumpTexture;
      } else {
        mat.albedoTexture = image('./textures/film/' + scan + '_diff_2k.jpg');
        mat.bumpTexture = image('./textures/' + scan + '_nor_1k.jpg', true);
        mat.bumpTexture.level = kind === 'brick' ? 0.82 : 0.46;
      }
      mat.metallicTexture = image('./textures/concrete_pavement_rough_1k.jpg', true);
      mat.useRoughnessFromMetallicTextureAlpha = false;
      mat.useRoughnessFromMetallicTextureGreen = true;
      mat.useMetallnessFromMetallicTextureBlue = false;
      mat.lightmapTexture = indirect;
      mat.useLightmapAsShadowmap = true;
      if (kind === 'stucco') mat.albedoColor.set(3.2, 4.8, 9.3);
      if (kind === 'brick') mat.albedoColor.set(3.4, 3.6, 3.8);
      if (kind === 'stone') mat.albedoColor.set(1.95, 1.85, 1.68);
    } else if (kind === 'glass' || balcony) {
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.alpha = kind === 'rail' ? 0.48 : 0.32;
      mat.roughness = balcony ? 0.39 : 0.108;
      mat.metallic = balcony ? 0 : 0.19;
      if (balcony) {
        // Both glass layers reflect the sun over the metal frames. Weight
        // each highlight by opacity so the frames still read at grazing angles.
        mat.useRadianceOverAlpha = false;
        mat.useSpecularOverAlpha = false;
        mat.metallicF0Factor = 0.16;
        mat.specularIntensity = 0.02;
      }
      mat.environmentIntensity = 1.38;
      if (kind === 'rail') {
        mat.albedoTexture = image('./textures/rivera/diamantis-rail.jpg');
        mat.albedoColor.set(4.8, 4.6, 4.5);
      }
    } else if (kind === 'alloy') {
      mat.metallic = 0.59;
      mat.roughness = 0.37;
    } else if (kind === 'room') {
      mat.albedoTexture = image('./textures/rivera/verdi-window.jpg');
      mat.emissiveTexture = mat.albedoTexture;
    }
  }
  return { apply, maps, shared };
}

// The asset contains one complete ring per setback. Scale around its
// own floor datum to accommodate the three measured penthouse heights.
export function floorTransforms({ start, floors, pitch } = {}) {
  if (
    !Number.isFinite(start) ||
    !Number.isInteger(floors) ||
    floors < 1 ||
    floors > 24 ||
    !(pitch >= 2 && pitch <= 4)
  )
    throw Error('Invalid Diamantis floor schedule');
  const repeat = new Float32Array(floors * 16);
  const scale = pitch / 2.9;
  for (let i = 0; i < floors; i++) {
    const m = Matrix.Scaling(1, scale, 1);
    m.setTranslationFromFloats(0, start * (1 - scale) + i * pitch, 0);
    m.copyToArray(repeat, i * 16);
  }
  return repeat;
}

// Floor transforms are local to the static glTF hierarchy. Shadow culling
// needs the same world * instance product used by Babylon's vertex shader.
// Leave the shared GLB matrices untouched for colour, history and mirrors.
export function worldFloors(repeat, world) {
  const result = new Float32Array(repeat.length);
  const local = Matrix.Identity();
  for (let j = 0; j < repeat.length; j += 16) {
    Matrix.FromArrayToRef(repeat, j, local);
    local.multiplyToArray(world, result, j);
  }
  return result;
}

export async function installArchitecture(scene, shadow, district = new Map(), playDetails = false) {
  const start = performance.now();
  const pack = await LoadAssetContainerAsync(base + 'frontages.glb', scene, { pluginExtension: '.glb' });
  const layers = [];
  const { apply, maps, shared } = finishes(scene, district);
  try {
    const rings = new Map();
    const materials = new Set();
    for (const mesh of pack.meshes) {
      if (!mesh.getTotalVertices()) continue;
      const [section, tier] = mesh.name.split('-');
      const [site, part] = section.split('_');
      if (
        !(site in sites) ||
        !['shell', 'fine'].includes(tier) ||
        !mesh.isVerticesDataPresent(VertexBuffer.UV2Kind) ||
        !mesh.material
      )
        throw Error('Unregistered architectural layer ' + mesh.name);
      let copies = 1;
      if (site !== 'mural' && part !== 'cap') {
        if (!rings.has(section)) rings.set(section, floorTransforms(mesh.metadata?.gltf?.extras));
        const repeat = rings.get(section);
        copies = repeat.length / 16;
        if (playDetails && !mesh.material.needAlphaBlending()) {
          shadowBatch(mesh, worldFloors(repeat, mesh.computeWorldMatrix(true)), localBox(mesh));
        }
        mesh.thinInstanceSetBuffer('matrix', repeat, 16, true);
        mesh.thinInstanceRefreshBoundingInfo();
      }
      if (shared.has(mesh.material.name)) {
        // The district uses bottom-left material UVs. Keep the second
        // channel in glTF orientation for the light atlas.
        const uv = mesh.getVerticesData(VertexBuffer.UVKind, true, true);
        for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i];
        mesh.setVerticesData(VertexBuffer.UVKind, uv);
      }
      if (playDetails && mesh.material.name === 'Rivera room') {
        const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
        mesh.setVerticesData('openingSize', openingMetrics(positions), false, 3);
      }
      materials.add(mesh.material);
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      layers.push({
        mesh,
        site,
        fine: tier === 'fine',
        active: false,
        triangles: (mesh.getTotalIndices() / 3) * copies,
      });
    }
    if (!Object.keys(sites).every((site) => layers.some((l) => l.site === site && !l.fine)))
      throw Error('Missing Rivera elevation');
    for (const mat of materials) apply(mat);
    pack.addAllToScene();
    for (const { mesh } of layers) {
      if (!mesh.material.needAlphaBlending()) shadow.addShadowCaster(mesh, false);
    }
    const setupMs = performance.now() - start;
    const room = [...materials].find((m) => m.name === 'Rivera room');
    const slab = [...materials].find((m) => m.name === 'Rivera stone');
    const apartments = playDetails && room ? new Apartment(room) : null;
    if (playDetails && slab) new MineralFinish(slab, 'Balcony concrete', 182, {}, true, true);
    if (apartments) {
      room.emissiveTexture = null;
      for (const mat of materials) {
        if (mat.name === 'Rivera rail' || mat.name === 'Rivera towerGlass') {
          const rail = mat.name === 'Rivera rail';
          mat.alpha = rail ? 0.28 : 0.24;
          mat.roughness = rail ? 0.21 : 0.15;
          mat.metallicF0Factor = 0.78;
          mat.environmentIntensity = rail ? 1.8 : 1.45;
          mat.specularIntensity = 0.33;
          mat.enableSpecularAntiAliasing = true;
        }
      }
    }
    return {
      // Preserve the real UV/instance layouts when priming a hidden facade.
      samples() {
        const unique = new Map();
        for (const { mesh } of layers) {
          const key = mesh.material.uniqueId + '/' + mesh.geometry.getVerticesDataKinds().join(',');
          const other = unique.get(key);
          if (!other || mesh.getTotalIndices() < other.getTotalIndices()) unique.set(key, mesh);
        }
        return [...unique.values()];
      },
      illuminate(lamps, play = false) {
        // Retain the baked occlusion beneath each slab. Neutral cement keeps
        // the illuminated outer band distinct from the recessed glazing.
        if (play) slab?.albedoColor.set(4.12, 4.37, 4.56);
        if (apartments) {
          apartments.lamps = lamps;
          return;
        }
        const gain = lamps * (play ? 1.68 : 1);
        room?.emissiveColor.set(1.48 * gain, 0.91 * gain, 0.45 * gain);
      },
      select(x, y) {
        for (const layer of layers) {
          const next = frontageRange(layer.site, layer.fine, layer.active, x, y);
          if (next !== layer.active) {
            layer.active = next;
            layer.mesh.setEnabled(next);
          }
        }
      },
      stats() {
        const active = layers.filter((l) => l.active);
        return {
          setupMs,
          reusedFinishes: shared.size,
          layers: active.length,
          towers: [...new Set(active.filter((l) => l.site !== 'mural').map((l) => l.site))],
          triangles: active.reduce((n, l) => n + l.triangles, 0),
          texturePixels: [...maps.values()].reduce(
            (sum, m) => sum + m.getSize().width * m.getSize().height,
            0
          ),
        };
      },
    };
  } catch (error) {
    pack.dispose();
    for (const map of maps.values()) map.dispose();
    throw error;
  }
}
