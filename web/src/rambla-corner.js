// Southwest corner of mesh 1008, seen from Rambla República de Chile.
// Mapillary 1388912776425580, 3647327908747955 and 1481502540549437.
// Use the measured returns of the wall, including the step at the east end.
import * as THREE from 'three';

const anchors = [
  [327.4, 96.7, 35.1],
  [330.5, 96.5, 35.1],
  [328.5, 102.6, 35],
  [331.5, 94.5, 26.8],
  [357, 96, 26.5],
  [360.5, 96.5, 27.4],
];

export function ramblaCorner(city) {
  const building = city.buildings[1008];
  if (!building || building[4] !== 2 || Math.abs(building[1] - 39.72) > 0.2) return null;
  const [base, , , , , , , , , floor, first] = building;
  if (!(floor > 2.5 && floor < 3.5 && first > 3)) return null;
  const { wall_pos: pos, wall_bld: ids } = city.arrays;
  const found = new Set();
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] !== 1008) continue;
    for (const a of anchors) {
      if (Math.hypot(pos[3 * i] - a[0], pos[3 * i + 1] - a[1], pos[3 * i + 2] - base - a[2]) < 0.15)
        found.add(a);
    }
  }
  if (found.size !== anchors.length) return null;

  const solid = [],
    glass = [],
    rails = [];
  const trim = 0x292d32,
    stone = 0xe4d9c3;
  function run(a, b, corner) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      length = Math.hypot(dx, dy);
    const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(dy, dx));
    // The outline runs counterclockwise. Local +Z points out toward the street.
    function panel(batch, u, z, offset, w, h, d, color) {
      const center = new THREE.Vector3(
        a[0] + (u * dx + offset * dy) / length,
        base + z + h / 2,
        -a[1] - (u * dy - offset * dx) / length
      );
      batch.push([new THREE.Matrix4().compose(center, rotation, new THREE.Vector3(w, h, d)), color]);
    }
    if (corner) {
      const top = first + 10 * floor;
      panel(glass, length / 2, first, 0.14, length, top - first, 0.22, 0x345062);
      const panes = Math.round(length / 1.1);
      for (let i = 0; i <= panes; i++)
        panel(solid, (i * length) / panes, first, 0.29, 0.085, top - first, 0.1, trim);
      for (let i = 0; i <= 10; i++)
        panel(solid, length / 2, first + i * floor - 0.13, 0.29, length, 0.25, 0.12, trim);
      panel(solid, length / 2, top + 0.12, 0.18, length, 35.1 - top - 0.12, 0.4, stone);
      return;
    }
    // Keep the unobstructed part of the original wall shader visible behind each rail.
    for (let i = 0; i <= 10; i++) {
      const z = first + i * floor;
      panel(solid, length / 2, z - 0.16, 0.49, length, 0.24, 1.18, stone);
      if (i === 10) continue;
      panel(rails, length / 2, z + 0.08, 1.04, length, 0.93, 0.045, 0x5a737e);
      panel(solid, length / 2, z + 1.01, 1.04, length, 0.062, 0.085, trim);
      const bays = Math.ceil(length / 3);
      for (let j = 0; j <= bays; j++)
        panel(solid, (j * length) / bays, z + 0.08, 1.04, 0.045, 0.94, 0.06, trim);
    }
  }
  run(anchors[2], anchors[0], true);
  run(anchors[0], anchors[1], true);
  run(anchors[3], anchors[4], false);
  run(anchors[4], anchors[5], false);
  const group = new THREE.Group();
  group.name = 'Rambla 1008';
  const box = new THREE.BoxGeometry();
  function batch(parts, material) {
    const mesh = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial(material), parts.length);
    const tint = new THREE.Color();
    parts.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, tint.setHex(color));
    });
    mesh.castShadow = parts === solid;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  batch(solid, { roughness: 0.67 });
  batch(glass, { roughness: 0.13, metalness: 0.42 });
  batch(rails, { roughness: 0.13, metalness: 0.22, transparent: true, opacity: 0.56, depthWrite: false });
  // Only suppress generated slabs on the matched frontage, not behind the tower.
  return {
    group,
    replaces: (s) =>
      s.b === building && ((s.ay + s.by) / 2 < 98.5 || ((s.ax + s.bx) / 2 < 329 && (s.ay + s.by) / 2 < 103)),
  };
}
