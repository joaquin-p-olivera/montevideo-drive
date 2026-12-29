// Panels already registered against the export are authoritative. Collect
// their complete near streams before removing any original wall or door.
import { assetBytes, assetStreams } from './asset-streams.js';
import { channel, linear, triangles } from './surface-data.js';
import { validateCuts } from '../panels.js';
import { accessDetails } from './access-details.js';
import { matchedElevations } from '../solano.js';
import { panelTextures } from './facade-pbr.js';

export async function panelModel(
  bytes,
  decode = (blob) => createImageBitmap(blob, { colorSpaceConversion: 'none' })
) {
  const { json, parts, slice } = assetStreams(bytes);
  const images = await Promise.all(
    json.images.map((i) => decode(new Blob([slice(i.bufferView)], { type: i.mimeType })))
  );
  const map = (ref) => images[json.textures[ref.index].source];
  for (const part of parts) {
    const mat = part.material,
      pbr = mat.pbrMetallicRoughness;
    part.layers = {
      color: map(pbr.baseColorTexture),
      normal: map(mat.normalTexture),
      orm: map(pbr.metallicRoughnessTexture),
    };
  }
  return { panels: json.extras.panels, parts };
}

function roofReturns(city, panels) {
  const xyz = [],
    rgb = [];
  const pos = city.arrays.wall_pos;
  for (const { building, triangles: faces, cut } of panels) {
    const color = city.buildings[building].slice(6, 9).map(linear);
    const top = cut[2][1];
    for (const i of faces) {
      const polygon = [];
      for (let j = 0; j < 3; j++) {
        const a = 3 * (i + j),
          b = 3 * (i + ((j + 1) % 3));
        if (pos[a + 2] > top) polygon.push([pos[a], pos[a + 2], -pos[a + 1]]);
        if (pos[a + 2] > top !== pos[b + 2] > top) {
          const t = (top - pos[a + 2]) / (pos[b + 2] - pos[a + 2]);
          polygon.push([pos[a] + t * (pos[b] - pos[a]), top, -pos[a + 1] - t * (pos[b + 1] - pos[a + 1])]);
        }
      }
      for (let j = 2; j < polygon.length; j++)
        for (const point of [polygon[0], polygon[j - 1], polygon[j]]) {
          xyz.push(...point);
          rgb.push(...color);
        }
    }
  }
  return xyz.length ? triangles(xyz, null, rgb) : null;
}

export function panelStreams(model, city, records) {
  const { panels, parts } = model;
  const protectedIds = new Set(matchedElevations(city).rows.map(([id]) => id));
  protectedIds.add(1008);
  const { walls, doors } = validateCuts(city, records, panels, protectedIds);
  const sources = parts.map((mesh) => ({ mesh, indices: [] }));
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
    const { color: image, normal: bump, orm } = mesh.layers;
    if (!color || !normal || !uv || !sky || !image || !bump || !orm) throw Error('Missing frontage channels');
    const rgb = new Float32Array(3 * color.count),
      st = new Float32Array(2 * uv.count);
    // Canvas-based Babylon textures flip V relative to glTF. Include the
    // baked sky access conservatively, since the direct term also sees it.
    for (let i = 0; i < color.count; i++) {
      const scale = 0.68 + 0.32 * sky.getX(i);
      rgb[3 * i] = color.getX(i) * scale;
      rgb[3 * i + 1] = color.getY(i) * scale;
      rgb[3 * i + 2] = color.getZ(i) * scale;
      st[2 * i] = uv.getX(i);
      st[2 * i + 1] = -uv.getY(i);
    }
    const g = {
      attributes: {
        position: geometry.attributes.position,
        normal,
        color: channel(rgb, 3),
        uv: channel(st, 2),
      },
      index: channel(geometry.index.array.constructor.from(indices), 1),
    };
    panelTextures.set(image, { normal: bump, orm });
    streams.push(['panel-' + material.name, g, undefined, undefined, image]);
  }
  const caps = roofReturns(city, panels);
  if (caps) streams.push(['paint', caps]);
  return { streams, walls, doors: new Set([...doors].map((i) => records.doors[i])), count: panels.length };
}

export async function loadPanels(read = assetBytes) {
  try {
    return await panelModel(await read('./assets/panels.bin', true));
  } catch (error) {
    console.warn('Keeping municipal walls after panel load failure', error);
    return null;
  }
}

export async function mappedFronts(city, ground, details, props, add, panels = loadPanels()) {
  const model = await panels;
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
