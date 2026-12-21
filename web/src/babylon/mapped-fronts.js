// Panels already registered against the export are authoritative. Collect
// their complete near streams before removing any original wall or door.
import * as T from 'three';
import { capAbove, fetchPanels, validateCuts } from '../panels.js';
import { accessDetails } from './access-details.js';
import { matchedElevations } from '../solano.js';
import { panelTextures } from './facade-pbr.js';

function roofReturns(city, panels) {
  const xyz = [],
    rgb = [],
    color = new T.Color();
  const pos = city.arrays.wall_pos;
  for (const { building, triangles, cut } of panels) {
    color.setRGB(...city.buildings[building].slice(6, 9), T.SRGBColorSpace);
    for (const i of triangles) {
      const polygon = capAbove(
        [0, 1, 2].map((j) => {
          const p = 3 * (i + j);
          return new T.Vector3(pos[p], pos[p + 2], -pos[p + 1]);
        }),
        cut[2][1]
      );
      for (let j = 2; j < polygon.length; j++)
        for (const p of [polygon[0], polygon[j - 1], polygon[j]]) {
          xyz.push(p.x, p.y, p.z);
          rgb.push(color.r, color.g, color.b);
        }
    }
  }
  if (!xyz.length) return null;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  g.computeVertexNormals();
  return g;
}

export function panelStreams(model, city, records) {
  const { panels } = model.parser.json.extras;
  const protectedIds = new Set(matchedElevations(city).rows.map(([id]) => id));
  protectedIds.add(1008);
  const { walls, doors } = validateCuts(city, records, panels, protectedIds);
  const sources = [];
  model.scene.traverse((mesh) => {
    if (mesh.isMesh) sources[model.parser.associations.get(mesh).primitives] = { mesh, indices: [] };
  });
  for (const panel of panels) {
    if (!panel.near.length) throw Error('Empty frontage ' + panel.building);
    for (const { primitive, firstTriangle, count } of panel.near) {
      const source = sources[primitive],
        index = source?.mesh.geometry.index;
      const start = 3 * firstTriangle,
        end = start + 3 * count;
      if (
        !index ||
        !Number.isInteger(start) ||
        start < 0 ||
        !Number.isInteger(end) ||
        end <= start ||
        end > index.count
      )
        throw Error('Invalid panel range ' + panel.building);
      for (let i = start; i < end; i++) source.indices.push(index.getX(i));
    }
  }
  const streams = [];
  for (const { mesh, indices } of sources) {
    const { material, geometry } = mesh;
    const { color, normal, uv, _sky: sky } = geometry.attributes;
    const image = material.map?.image;
    if (
      !color ||
      !normal ||
      !uv ||
      !sky ||
      !image ||
      !material.normalMap?.image ||
      !material.metalnessMap?.image
    )
      throw Error('Missing frontage channels');
    const g = new T.BufferGeometry();
    g.setAttribute('position', geometry.attributes.position);
    g.setAttribute('normal', normal);
    g.setIndex(indices);
    const rgb = new T.BufferAttribute(new Float32Array(3 * color.count), 3);
    const st = new T.BufferAttribute(new Float32Array(2 * uv.count), 2);
    // Canvas-based Babylon textures flip V relative to glTF. Include the
    // baked sky access conservatively, since the direct term also sees it.
    for (let i = 0; i < color.count; i++) {
      const scale = 0.68 + 0.32 * sky.getX(i);
      rgb.setXYZ(i, color.getX(i) * scale, color.getY(i) * scale, color.getZ(i) * scale);
      st.setXY(i, uv.getX(i), -uv.getY(i));
    }
    g.setAttribute('color', rgb);
    g.setAttribute('uv', st);
    panelTextures.set(image, { normal: material.normalMap.image, orm: material.metalnessMap.image });
    streams.push(['panel-' + material.name, g, undefined, material.color, image]);
  }
  const caps = roofReturns(city, panels);
  if (caps) streams.push(['paint', caps]);
  return { streams, walls, doors: new Set([...doors].map((i) => records.doors[i])), count: panels.length };
}

export async function mappedFronts(city, ground, details, props, add) {
  const model = await fetchPanels('./assets/panels.bin');
  let baked;
  if (model) {
    try {
      baked = panelStreams(model, city, props.bdetails);
    } catch (error) {
      console.warn('Keeping municipal walls after panel validation failure', error);
    }
  }
  if (baked) for (const stream of baked.streams) add(...stream);
  city.panelCuts = baked?.walls;
  const accesses = accessDetails(city, ground, details, props, add, baked?.doors);
  return { ...accesses, mappedPanels: baked?.count ?? 0, panelTrianglesReplaced: baked?.walls.size ?? 0 };
}
