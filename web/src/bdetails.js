// Small building parts placed by the pipeline on the real LoD2.2 surfaces (see export_web.building_details):
// street doors at the IM access points, rooftop machine rooms and water tanks, AC units, shop awnings.
import { lampUniforms } from './lamplight.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toModel } from './model-space.js';

const UP = new THREE.Vector3(0, 1, 0);

function instanced(geo, mat, items, place, colors) {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    s = new THREE.Vector3(1, 1, 1),
    c = new THREE.Color();
  items.forEach((it, i) => {
    const [x, y, z, angle, sx = 1] = place(it);
    q.setFromAxisAngle(UP, angle);
    s.set(sx, 1, 1);
    m.compose(toModel(x, y, z), q, s);
    mesh.setMatrixAt(i, m);
    if (colors) mesh.setColorAt(i, c.set(colors(it, i)));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Bake small parts into the existing instanced batches. Coordinates are
// in the frame of the opening, with +Z toward the street.
function assembly(pieces) {
  return mergeGeometries(
    pieces.map(([geometry, tint]) => {
      const color = new THREE.Color(tint);
      const rgb = new THREE.Float32BufferAttribute(
        new Float32Array(geometry.attributes.position.count * 3),
        3
      );
      for (let i = 0; i < rgb.count; i++) rgb.setXYZ(i, color.r, color.g, color.b);
      return geometry.setAttribute('color', rgb);
    })
  );
}
const part = (w, h, d, x, y, z, tint) => [new THREE.BoxGeometry(w, h, d).translate(x, y, z), tint];

function entrances(records, panelDoors) {
  // Multiple street numbers may project onto exactly the same opening.
  // Keep the first colour index and leave the municipal records intact.
  const seen = new Set(),
    houseDoors = [],
    lobbyDoors = [];
  let index = 0;
  for (const p of records) {
    const key = p.join(',');
    const paint = p[4] === 0 ? index++ : 0;
    // Count replaced doors for the paint sequence of the remaining houses.
    if (seen.has(key) || panelDoors?.has(p)) continue;
    seen.add(key);
    if (p[4] === 0) houseDoors.push([...p, paint]);
    else lobbyDoors.push(p);
  }
  return { houseDoors, lobbyDoors };
}

export function buildBuildingDetails(d) {
  if (!d) return [];
  const out = [];
  const { houseDoors, lobbyDoors } = entrances(d.doors, d.panelDoors);
  const atDoor = ([x, y, z, angle]) => [x, y, z, angle];
  const trim = 0xd8d4cc,
    metal = 0x383d42,
    satin = 0xbab6ab;
  if (houseDoors.length) {
    const frame = assembly([
      part(1.24, 2.36, 0.06, 0, 1.18, 0.03, 0x35312d),
      ...[-1, 1].map((k) => part(0.1, 2.24, 0.16, k * 0.57, 1.12, 0.075, trim)),
      part(1.24, 0.12, 0.18, 0, 2.3, 0.085, trim),
      part(1.12, 0.055, 0.24, 0, 0.028, 0.1, 0x858079),
      part(0.055, 0.19, 0.018, 0.39, 1.02, 0.116, metal),
      part(0.035, 0.033, 0.065, 0.39, 1.065, 0.148, satin),
      part(0.14, 0.028, 0.032, 0.34, 1.065, 0.18, satin),
    ]);
    const leaf = assembly([
      part(1, 2.18, 0.04, 0, 1.11, 0.08, 0x8b8b8b),
      ...Array.from({ length: 6 }, (_, i) =>
        part(0.162, 2.13, 0.012, (i - 2.5) / 6, 1.12, 0.102, i % 2 ? 0xf4f4f4 : 0xffffff)
      ),
    ]);
    const woodColors = ['#5b3a24', '#3d2a1d', '#6e4b2e', '#2f3336', '#4a4f55', '#7a5a3a'];
    // One transform per entrance. Instance paint affects only the timber.
    const door = mergeGeometries([frame, leaf]);
    const wood = new Float32Array(door.attributes.position.count);
    wood.fill(1, frame.attributes.position.count);
    door.setAttribute('wood', new THREE.BufferAttribute(wood, 1));
    const finish = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
    finish.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'attribute float wood; varying float vWood;\n' +
        shader.vertexShader.replace(
          '#include <color_vertex>',
          `
        #include <color_vertex>
        vWood=wood;
        vColor.rgb=mix(color.rgb,vColor.rgb,wood);
      `
        );
      shader.fragmentShader =
        'varying float vWood;\n' +
        shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `
        #include <roughnessmap_fragment>
        roughnessFactor-=.1*vWood;
      `
        );
    };
    out.push(instanced(door, finish, houseDoors, atDoor, (p) => woodColors[p[5] % woodColors.length]));
  }
  if (lobbyDoors.length) {
    const frame = assembly([
      part(1.9, 2.7, 0.08, 0, 1.35, 0.04, metal),
      ...[-1, 1].map((k) => part(0.105, 2.6, 0.15, k * 0.895, 1.3, 0.075, metal)),
      part(1.9, 0.2, 0.15, 0, 2.6, 0.075, metal),
      part(1.72, 0.06, 0.06, 0, 2.16, 0.136, metal),
      part(0.06, 2.16, 0.06, 0.24, 1.08, 0.136, metal),
      part(1.7, 0.13, 0.08, 0, 0.065, 0.14, satin),
      ...[0.82, 1.42].map((y) => part(0.027, 0.027, 0.095, 0.13, y, 0.165, satin)),
      part(0.034, 0.78, 0.034, 0.13, 1.12, 0.214, satin),
    ]);
    const pane = new THREE.BoxGeometry(1.7, 2.5, 0.04).translate(0, 1.25, 0.1);
    out.push(
      instanced(
        frame,
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.55 }),
        lobbyDoors,
        atDoor
      )
    );
    const glazing = new THREE.MeshStandardMaterial({ color: 0x26343b, roughness: 0.09, metalness: 0.4 });
    glazing.onBeforeCompile = (shader) => {
      shader.uniforms.lobbyNight = lampUniforms.uLampNight;
      shader.vertexShader =
        'varying vec3 lobby;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
        #include <begin_vertex>
        lobby=vec3(position.xy,fract(dot(instanceMatrix[3].xz,vec2(.317,.413))));
      `
        );
      shader.fragmentShader =
        'uniform float lobbyNight; varying vec3 lobby;\n' +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `
        #include <emissivemap_fragment>
        vec2 d=vec2(lobby.x*.91,lobby.y*.59-1.17);
        float pool=max(0.,1.-dot(d,d));
        totalEmissiveRadiance+=vec3(.22,.144,.077)*pool*pool*lobbyNight*lobby.z;
      `
        );
    };
    out.push(instanced(pane, glazing, lobbyDoors, atDoor));
  }
  // rooftop machine rooms (stair/elevator housings)
  if (d.rooms.length) {
    // Layer the plinth, drip edge and coping within the surveyed envelope.
    const room = assembly([
      part(2.54, 2.36, 2.74, 0, 1.18, 0, 0xd6d3cc),
      part(2.57, 0.21, 2.77, 0, 0.105, 0, 0x88847c),
      part(2.56, 0.085, 2.76, 0, 2.345, 0, 0x99968e),
      part(2.6, 0.12, 2.8, 0, 2.44, 0, 0xe3ded4),
    ]);
    out.push(
      instanced(
        room,
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
        d.rooms,
        (p) => [p[0], p[1], p[2], p[3]]
      )
    );
  }
  // water tanks: black plastic on houses, fibre-cement on buildings
  const smallT = d.tanks.filter((t) => t[3] === 0),
    bigT = d.tanks.filter((t) => t[3] === 1);
  if (smallT.length) {
    // Moulded bands, shoulder and lid on the original tank footprint.
    const profile = [
      [0, 0],
      [0.56, 0],
      [0.6, 0.06],
      [0.59, 0.22],
      [0.56, 0.24],
      [0.56, 0.28],
      [0.59, 0.3],
      [0.57, 0.79],
      [0.54, 0.81],
      [0.54, 0.85],
      [0.57, 0.87],
      [0.56, 0.99],
      [0.37, 1.13],
      [0.28, 1.13],
      [0.28, 1.19],
      [0, 1.19],
    ];
    const g = new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r, y)),
      14
    );
    out.push(
      instanced(g, new THREE.MeshStandardMaterial({ color: 0x1c1e20, roughness: 0.5 }), smallT, (p) => [
        p[0],
        p[1],
        p[2],
        0,
      ])
    );
  }
  if (bigT.length) {
    const g = mergeGeometries([
      new THREE.CylinderGeometry(1, 1, 1.525, 16, 1, true).translate(0, 1.4775, 0),
      new THREE.CylinderGeometry(1.045, 1.045, 0.1, 16).translate(0, 2.29, 0),
      new THREE.CylinderGeometry(1.035, 1.035, 0.11, 16).translate(0, 0.66, 0),
      new THREE.BoxGeometry(1.8, 0.6, 1.8).translate(0, 0.3, 0),
    ]);
    out.push(
      instanced(g, new THREE.MeshStandardMaterial({ color: 0xb9b8b2, roughness: 0.85 }), bigT, (p) => [
        p[0],
        p[1],
        p[2],
        0,
      ])
    );
  }
  // AC units hung on apartment facades
  if (d.acs.length) {
    const g = assembly([
      part(0.8, 0.55, 0.3, 0, 0.27, 0, 0xe4e4e0),
      [new THREE.CircleGeometry(0.209, 20).translate(-0.104, 0.27, 0.152), 0x343a3b],
      [new THREE.CircleGeometry(0.05, 12).translate(-0.104, 0.27, 0.159), 0x999d99],
      ...Array.from({ length: 9 }, (_, i) => {
        const y = (i - 4) * 0.045;
        return part(2 * Math.sqrt(0.209 ** 2 - y * y), 0.012, 0.01, -0.104, 0.27 + y, 0.164, 0xb9bcb9);
      }),
      part(0.012, 0.5, 0.01, 0.176, 0.27, 0.153, 0x909792),
      ...[-0.27, 0.27].map((x) => part(0.045, 0.045, 0.39, x, -0.025, -0.026, 0x646867)),
    ]);
    out.push(
      instanced(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), d.acs, (p) => [
        p[0],
        p[1],
        p[2],
        p[3],
      ])
    );
  }
  // shop awnings: fabric sloping down from the wall
  if (d.awnings.length) {
    // The exported centre is 60 cm out from the wall. Reach the wall
    // after rotation and join the fabric, valance and edge at the same point.
    const pitch = 0.38,
      drop = 0.6 * Math.tan(pitch);
    const g = assembly([
      [new THREE.BoxGeometry(1, 0.04, 1.2 / Math.cos(pitch)).rotateX(pitch), 0xffffff],
      part(1, 0.17, 0.028, 0, -drop - 0.078, 0.6, 0xe9e6e0),
      part(1, 0.025, 0.038, 0, -drop - 0.16, 0.6, 0xafa69d),
      part(1, 0.09, 0.08, 0, drop, -0.565, 0xaaa8a2),
      ...[-0.48, 0.48].map((x) => part(0.012, 0.04, 1.19, x, -drop - 0.025, 0, 0xa9a9a9)),
    ]);
    const pal = ['#2f6b3f', '#a8322d', '#24496e', '#c9b48a', '#7b2d4b', '#e0dcd2'];
    out.push(
      instanced(
        g,
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
        d.awnings,
        (p) => [p[0], p[1], p[2], p[3], p[5]],
        (p) => pal[p[4] % pal.length]
      )
    );
  }
  console.info(
    '[bdetails] openings',
    houseDoors.length + lobbyDoors.length,
    'rooms',
    d.rooms.length,
    'tanks',
    d.tanks.length,
    'acs',
    d.acs.length,
    'awnings',
    d.awnings.length
  );
  return out;
}
