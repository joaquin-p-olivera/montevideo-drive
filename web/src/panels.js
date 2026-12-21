import { masonryWeather } from './masonry.js';
// Optional desktop panels baked with tools/bake-panels.py. Never modify
// collision geometry. The original wall stays in place on any load failure.
import * as THREE from 'three';
import { staticSky } from './baked-sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadTiled } from './exterior.js';
import { matchedElevations } from './solano.js';

export function validateCuts(city, details, panels, protectedIds) {
  const { wall_bld: ids, wall_pos: xyz, wall_front: front } = city.arrays;
  const walls = new Set(),
    doors = new Set();
  for (const panel of panels) {
    const { building, triangles, door, ends, cut } = panel;
    const fail = () => {
      throw Error('Stale facade anchor ' + building);
    };
    if (protectedIds.has(building) || !triangles.length || cut.length !== 4) fail();
    let bottom = Infinity;
    const tops = [-Infinity, -Infinity];
    for (const i of triangles) {
      if (walls.has(i) || i % 3 || !front[i]) fail();
      walls.add(i);
      for (let j = i; j < i + 3; j++) {
        const side = ends.findIndex(([x, y]) => x === xyz[3 * j] && y === xyz[3 * j + 1]);
        if (ids[j] !== building || side < 0) fail();
        const height = xyz[3 * j + 2];
        bottom = Math.min(bottom, height);
        tops[side] = Math.max(tops[side], height);
      }
    }
    if (bottom !== panel.bottom || Math.abs(Math.min(...tops) - cut[2][1]) > 0.0001) fail();
    if (door !== null) {
      const pos = details.doors[door];
      if (!pos || doors.has(door) || !panel.entry) fail();
      const [ex, ey, ez] = panel.entry;
      if (Math.hypot(pos[0] - ex, pos[1] + ez, pos[2] - ey) > 0.36) fail();
      const [x, y, z] = cut[0],
        dx = cut[1][0] - x,
        dz = cut[1][2] - z;
      const u = ((pos[0] - x) * dx + (-pos[1] - z) * dz) / (dx * dx + dz * dz);
      if (u <= 0 || u >= 1 || Math.hypot(pos[0] - x - u * dx, pos[1] + z + u * dz, pos[2] - y) > 0.36) fail();
      doors.add(door);
    }
  }
  return { walls, doors };
}

// Clip in elevation, keeping the exact roof contour above the rectangular cut.
export function capAbove(triangle, y) {
  const out = [];
  for (let i = 0; i < 3; i++) {
    const a = triangle[i],
      b = triangle[(i + 1) % 3];
    if (a.y > y) out.push(a);
    if (a.y > y !== b.y > y) out.push(a.clone().lerp(b, (y - a.y) / (b.y - a.y)));
  }
  return out;
}

function caps(city, panels) {
  const pos = [],
    colors = [],
    color = new THREE.Color();
  for (const { building, triangles, cut } of panels) {
    color.setRGB(...city.buildings[building].slice(6, 9), THREE.SRGBColorSpace);
    for (const i of triangles) {
      const triangle = [0, 1, 2].map((j) => {
        const p = city.arrays.wall_pos,
          k = 3 * (i + j);
        return new THREE.Vector3(p[k], p[k + 2], -p[k + 1]);
      });
      const polygon = capAbove(triangle, cut[2][1]);
      for (let j = 2; j < polygon.length; j++)
        for (const p of [polygon[0], polygon[j - 1], polygon[j]]) {
          pos.push(p.x, p.y, p.z);
          colors.push(color.r, color.g, color.b);
        }
    }
  }
  if (!pos.length) return [];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide })
  );
  mesh.name = 'Roof returns';
  mesh.castShadow = mesh.receiveShadow = true;
  return [mesh];
}

// A separate layer per material keeps repeating metre-scale UVs and the
// mip chains isolated. This avoids atlas seams at grazing angles.
function textureLayers(meshes, slot) {
  const { width, height } = meshes[0].material[slot].image;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const stride = width * height * 4,
    data = new Uint8Array(stride * meshes.length);
  meshes.forEach(({ material }, i) => {
    const image = material[slot].image;
    if (image.width !== width || image.height !== height) throw Error('Mismatched panel texture');
    ctx.drawImage(image, 0, 0);
    data.set(ctx.getImageData(0, 0, width, height).data, i * stride);
  });
  const map = new THREE.DataArrayTexture(data, width, height, meshes.length);
  if (slot === 'map') map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

// Preserve original glTF ranges on disk. Runtime LODs address the merged
// index stream, in the same primitive order as mergeGeometries.
export function batchRanges(panels, meshes) {
  let offset = 0;
  const starts = meshes.map((m) => {
    const first = offset;
    offset += m.geometry.index.count / 3;
    return first;
  });
  for (const p of panels)
    for (const r of [...p.near, ...p.far]) {
      const first = starts[r.primitive];
      if (
        first === undefined ||
        r.firstTriangle < 0 ||
        r.firstTriangle + r.count > meshes[r.primitive].geometry.index.count / 3
      )
        throw Error('Invalid panel batch');
      r.firstTriangle += first;
      r.primitive = 0;
    }
}

function batchFronts(panels, meshes, night) {
  const layers = meshes.map((m) => m.material.name);
  const geometry = mergeGeometries(
    meshes.map(({ geometry: g }, layer) => {
      const sky = g.attributes._sky;
      const values = new Uint8Array(4 * sky.count);
      for (let i = 0; i < sky.count; i++) {
        values[4 * i] = Math.round(sky.getX(i) * 255);
        values[4 * i + 1] = sky.itemSize > 1 ? Math.round(sky.getY(i) * 255) : 0;
        values[4 * i + 2] = layer;
      }
      g.setAttribute('_sky', new THREE.BufferAttribute(values, 4, true));
      return g;
    })
  );
  if (!geometry) throw Error('Incompatible panel geometry');
  const textures = {
    panelColor: { value: textureLayers(meshes, 'map') },
    panelNormal: { value: textureLayers(meshes, 'normalMap') },
    panelOrm: { value: textureLayers(meshes, 'metalnessMap') },
    // Share the scans and two-metre courses with the adjoining city walls.
    panelBrick: { value: loadTiled('brick_wall_02_diff') },
    panelBrickN: { value: loadTiled('brick_wall_02_nor', false) },
    panelNight: night,
  };
  batchRanges(panels, meshes);
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });
  Object.assign(m.defines, { USE_UV: '', USE_NORMALMAP_TANGENTSPACE: '', USE_TANGENT: '' });
  m.customProgramCacheKey = () => 'fronts-' + layers.join('-');
  m.onBeforeCompile = (shader) => {
    masonryWeather(shader);
    Object.assign(shader.uniforms, textures);
    shader.vertexShader =
      'attribute vec4 _sky; varying vec3 panelData;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        panelData=vec3(_sky.xy,_sky.z*255.);`
      );
    shader.fragmentShader =
      `
      uniform highp sampler2DArray panelColor, panelNormal, panelOrm;
      uniform sampler2D panelBrick, panelBrickN;
      uniform float panelNight;
      varying vec3 panelData;
    ` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
        vec3 panelUV=vec3(vUv,floor(panelData.z+.5));
        float panelGlass=float(panelUV.z==${layers.indexOf('glass')}.);
        bool concrete=panelUV.z==${layers.indexOf('concrete')}.;
        vec3 orm=texture(panelOrm,panelUV).rgb;
        vec3 finish=texture(panelColor,panelUV).rgb;
        bool brick=panelUV.z==${layers.indexOf('brick')}.;
        vec2 bond=vUv*vec2(.5,-.5);
        vec2 bx=dFdx(bond), by=dFdy(bond);
        #ifdef MINERAL_SCAN
          vec2 mineral=mineralGrain(bond*2.,length(vViewPosition));
        #endif
        if(brick) {
          // COLOR_0 already includes the brick tint in linear light.
          // Remove that base, retaining the baked splash and eave shading.
          vec3 scan=textureGrad(panelBrick,bond,bx,by).rgb;
          finish=firedBrick(vec3(.2633,.07324,.03968),scan)/vec3(.2633,.07324,.03968);
          orm.rg=vec2(.96,.87-.12*scan.r);
        }
        diffuseColor.rgb*=mix(vec3(1.),finish,concrete?.39:1.);
        #ifdef MINERAL_SCAN
          if(concrete || panelUV.z==${layers.indexOf('plaster')}.) {
            orm.g=clamp(orm.g+mineralCoat(diffuseColor.rgb,mineral,concrete?1.:.08,-vUv.y),.4,1.);
          }
        #endif
        // regional_pbr_glb uses metre UVs with negative Y above grade.
        if(brick || concrete || panelUV.z==${layers.indexOf('plaster')}.) {
          vec3 point=cameraPosition-vViewPosition*mat3(viewMatrix);
          orm.g-=.22*dampFinish(diffuseColor.rgb,point,-vUv.y,brick?1.:.77);
        }
      `
        )
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=orm.g;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=orm.b;')
        .replace(
          '#include <normal_fragment_maps>',
          `
        vec3 panelN=texture(panelNormal,panelUV).xyz*2.-1.;
        if(brick) {
          panelN=textureGrad(panelBrickN,bond,bx,by).xyz*2.-1.;
          panelN.xy*=vec2(.86,-.86);
        }
        panelN.xy*=concrete?.35:1.;
        normal=normalize(tbn*panelN);
      `
        )
        .replace(
          '#include <aomap_fragment>',
          `
        #include <aomap_fragment>
        float skyAccess=panelData.x*orm.r;
        reflectedLight.indirectDiffuse*=skyAccess;
        reflectedLight.indirectSpecular*=mix(1.,skyAccess,.58);
        if(panelGlass>.5) {
          float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
          reflectedLight.indirectSpecular*=.88+.55*grazing;
          totalEmissiveRadiance+=panelNight*vec3(.29,.197,.11)*panelData.y*skyAccess;
        }`
        );
  };
  m.addEventListener('dispose', () => {
    for (const key of ['panelColor', 'panelNormal', 'panelOrm']) textures[key].value.dispose();
  });
  const mesh = new THREE.Mesh(geometry, m);
  mesh.name = 'PBR fronts';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.panel = 'panel';
  mesh.userData.panelLayers = layers;
  return mesh;
}

// Keep both LODs in one vertex stream. Change only indices at crossings,
// with a 14 m hysteresis band to prevent repeated swaps near the threshold.
export function panelLevels(panels, meshes, limit) {
  const groups = meshes.map((mesh) => {
    const index = mesh.geometry.index;
    index.setUsage(THREE.DynamicDrawUsage);
    return { mesh, index, all: index.array.slice(), bounds: new THREE.Box3() };
  });
  for (const p of panels) {
    p.center = new THREE.Vector3().fromArray(p.cut[0]).lerp(new THREE.Vector3().fromArray(p.cut[2]), 0.5);
    // Include the projecting slab, cornice and the skirt below grade.
    p.bounds = new THREE.Box3()
      .setFromPoints(p.cut.map((a) => new THREE.Vector3().fromArray(a)))
      .expandByScalar(2);
    for (const range of [...p.near, ...p.far]) {
      const group = groups[range.primitive];
      const start = 3 * range.firstTriangle,
        end = start + 3 * range.count;
      if (!group || start < 0 || end > group.all.length || !range.count) throw Error('Invalid facade range');
      range.indices = group.all.subarray(start, end);
    }
  }
  return (position) => {
    let changed = false;
    for (const panel of panels) {
      const near =
        panel.center.distanceToSquared(position) < (limit + (panel.active === 'near' ? 14 : 0)) ** 2;
      const level = near ? 'near' : 'far';
      if (panel.active !== level) {
        panel.active = level;
        changed = true;
      }
    }
    if (!changed) return;
    for (const group of groups) {
      group.count = 0;
      group.bounds.makeEmpty();
    }
    for (const p of panels)
      for (const range of p[p.active]) {
        const g = groups[range.primitive];
        g.bounds.union(p.bounds);
        g.index.array.set(range.indices, g.count);
        g.count += range.indices.length;
      }
    for (const { index, mesh, count, bounds } of groups) {
      mesh.geometry.boundingSphere = bounds.getBoundingSphere(
        mesh.geometry.boundingSphere || new THREE.Sphere()
      );
      mesh.visible = count > 0;
      mesh.geometry.setDrawRange(0, count);
      index.clearUpdateRanges();
      if (count) index.addUpdateRange(0, count);
      index.needsUpdate = true;
    }
  };
}

// The low-resolution street probe needs a closed silhouette, not fittings
// or normal maps. Combine the far stream once into a single tinted surface.
function probeSurface(panels, meshes) {
  const positions = [],
    colors = [];
  const color = new THREE.Color();
  for (const p of panels)
    for (const r of p.far) {
      const { geometry, material } = meshes[r.primitive];
      const { position, color: tint } = geometry.attributes;
      for (const i of r.indices) {
        positions.push(position.getX(i), position.getY(i), position.getZ(i));
        color.copy(material.color);
        if (tint) color.multiply(new THREE.Color().fromBufferAttribute(tint, i));
        colors.push(color.r, color.g, color.b);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}

export async function fetchPanels(url) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw Error('Facade HTTP ' + response.status);
    const bytes = await new Response(
      response.body.pipeThrough(new DecompressionStream('gzip'))
    ).arrayBuffer();
    return await new GLTFLoader().parseAsync(bytes, '');
  } catch (error) {
    console.warn('Using original Buceo walls', error);
    return null;
  }
}

export function loadPanels(gltf, city, details, night, ultra) {
  if (!gltf) return null;
  try {
    const panels = gltf.parser.json.extras.panels;
    const manual = new Set(matchedElevations(city).rows.map((row) => row[0]));
    manual.add(1008);
    const { walls, doors } = validateCuts(city, details, panels, manual);
    const primitives = [];
    gltf.scene.traverse((mesh) => {
      if (!mesh.isMesh) return;
      if (!mesh.geometry.attributes._sky || !mesh.material.normalMap) throw Error('Incomplete PBR model');
      primitives[gltf.parser.associations.get(mesh).primitives] = mesh;
    });
    const batch = [batchFronts(panels, primitives, night)];
    staticSky(batch[0].material, city, true);
    const update = panelLevels(panels, batch, ultra ? 84 : 56);
    const meshes = [...batch, ...caps(city, panels)];
    if (ultra) batch[0].userData.makeProbe = () => probeSurface(panels, batch);
    const panelDoors = new Set([...doors].map((i) => details.doors[i]));
    return { walls, meshes, panels, update, details: { ...details, panelDoors } };
  } catch (error) {
    console.warn('Using original Buceo walls', error);
    return null;
  }
}
