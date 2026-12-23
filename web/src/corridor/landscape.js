import * as Geo from '../geometry/index.js';
import { buildTrees } from '../props.js';

// The regional meshes have no surveyed facade attributes. Use a lightweight
// illustrative finish in the corridor only. Floor heights and colour seeds
// survive geometry batching, without a separate draw for every building.
export function frontage(map) {
  if (typeof document === 'undefined') return map;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d');
  c.fillStyle = '#c6b7a7';
  c.fillRect(0, 0, 256, 256);
  if (map?.image) c.drawImage(map.image, 0, 0, 256, 256);
  c.fillStyle = '#968878';
  c.fillRect(0, 0, 256, 9);
  c.fillStyle = '#eee7dd';
  c.fillRect(44, 48, 168, 150);
  c.fillStyle = '#395061';
  c.fillRect(49, 53, 74, 138);
  c.fillRect(129, 53, 77, 138);
  c.fillStyle = '#252c31';
  c.fillRect(49, 53, 157, 9);
  const out = new Geo.Raster(canvas);
  out.colorSpace = Geo.srgb;
  return out;
}
function trees(group) {
  const parts = group.children.filter((m) => m.userData.prototype === 'tree');
  if (!parts.length) return;
  const t = parts[0],
    points = [],
    mat = new Geo.Pose();
  const pos = new Geo.Point(),
    q = new Geo.Rotation(),
    scale = new Geo.Point();
  for (let i = 0; i < t.count; i++) {
    t.getMatrixAt(i, mat);
    mat.decompose(pos, q, scale);
    points.push([pos.x, -pos.z, pos.y, scale.y, scale.x, '']);
  }
  group.remove(...parts);
  const batches = buildTrees(points, { default: [0.094, 0.21, 0.06] });
  for (const mesh of batches) {
    if (mesh.userData.instanceLOD.near) {
      mesh.geometry.dispose();
      mesh.dispose();
    } else group.add(mesh);
  }
}

function paving(mesh, texture, scale) {
  const p = mesh.geometry.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i) / scale;
    uv[i * 2 + 1] = p.getZ(i) / scale;
  }
  mesh.geometry.setAttribute('uv', new Geo.Attribute(uv, 2));
  mesh.material.map = texture;
  mesh.material.metalness = 0;
  mesh.material.roughness = 0.92;
  mesh.material.color.set(0xffffff);
}

export async function landscape(scene, renderer, materialsOnly = false) {
  const loader = new Geo.ImageSource().setPath('./textures/');
  const [road, walk, grass] = await Promise.all(
    ['asphalt_02', 'concrete_tiles', 'leafy_grass'].map(async (name) => {
      const map = await loader.loadAsync(name + '_diff_1k.jpg');
      map.wrapS = map.wrapT = Geo.repeat;
      map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      map.colorSpace = Geo.srgb;
      return map;
    })
  );
  const bay = frontage();
  const materials = {
    style(group, { layer }) {
      if (layer === 'props') trees(group);
      group.traverse((mesh) => {
        if (!mesh.isMesh) return;
        mesh.receiveShadow = true;
        mesh.castShadow = layer === 'buildings' || layer === 'props';
        if (layer === 'streets') {
          if (mesh.name === 'road') paving(mesh, road, 8);
          else paving(mesh, walk, 4);
        }
        if (layer === 'terrain') paving(mesh, grass, 8);
        if (layer === 'buildings') {
          const g = mesh.geometry;
          if (!g.boundingBox) g.computeBoundingBox();
          const attr = new Float32Array(g.attributes.position.count * 2);
          const seed = parseInt(mesh.name.slice(-4), 16) / 65535;
          for (let i = 0; i < attr.length; i += 2) {
            attr[i] = g.boundingBox.min.y;
            attr[i + 1] = seed;
          }
          g.setAttribute('house', new Geo.Attribute(attr, 2));
          mesh.material.map = bay;
        }
      });
    },
  };
  if (materialsOnly) return materials;
  scene.background = new Geo.Pigment(0xd4e6ee);
  renderer.daylight();
  return {
    ...materials,
    follow(p) {
      renderer.sunTarget = p;
    },
  };
}
