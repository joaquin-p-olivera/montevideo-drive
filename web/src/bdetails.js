// Small building parts placed by the pipeline on the real LoD2.2 surfaces (see export_web.building_details):
// street doors at the IM access points, rooftop machine rooms and water tanks, AC units, shop awnings.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toThree } from './world.js';

const UP = new THREE.Vector3(0, 1, 0);

function instanced(geo, mat, items, place, colors) {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
  items.forEach((it, i) => {
    const [x, y, z, angle, sx = 1] = place(it);
    q.setFromAxisAngle(UP, angle);
    s.set(sx, 1, 1);
    m.compose(toThree(x, y, z), q, s);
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
  return mergeGeometries(pieces.map(([geometry, tint]) => {
    const color = new THREE.Color(tint);
    const rgb = new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count*3),3);
    for (let i=0; i<rgb.count; i++) rgb.setXYZ(i,color.r,color.g,color.b);
    return geometry.setAttribute('color',rgb);
  }));
}
const part = (w,h,d,x,y,z,tint) => [new THREE.BoxGeometry(w,h,d).translate(x,y,z),tint];

function entrances(records) {
  // Multiple street numbers may project onto exactly the same opening.
  // Keep the first colour index and leave the municipal records intact.
  const seen = new Set(), houseDoors = [], lobbyDoors = [];
  let index = 0;
  for (const p of records) {
    const key = p.join(',');
    const paint = p[4] === 0 ? index++ : 0;
    if (seen.has(key)) continue;
    seen.add(key);
    if (p[4] === 0) houseDoors.push([...p,paint]);
    else lobbyDoors.push(p);
  }
  return {houseDoors,lobbyDoors};
}

export function buildBuildingDetails(d) {
  if (!d) return [];
  const out = [];
  const {houseDoors,lobbyDoors} = entrances(d.doors);
  const atDoor = ([x,y,z,angle]) => [x,y,z,angle];
  const trim = 0xd8d4cc, metal = 0x383d42, satin = 0xbab6ab;
  if (houseDoors.length) {
    const frame = assembly([
      part(1.24,2.36,.06,0,1.18,.03,0x35312d),
      ...[-1,1].map(k=>part(.10,2.24,.16,k*.57,1.12,.075,trim)),
      part(1.24,.12,.18,0,2.30,.085,trim),
      part(1.12,.055,.24,0,.028,.10,0x858079),
      part(.055,.19,.018,.39,1.02,.116,metal),
      part(.035,.033,.065,.39,1.065,.148,satin),
      part(.14,.028,.032,.34,1.065,.18,satin),
    ]);
    const leaf = assembly([
      part(1,2.18,.04,0,1.11,.08,0x8b8b8b),
      ...Array.from({length:6},(_,i)=>part(.162,2.13,.012,(i-2.5)/6,1.12,.102,i%2 ? 0xf4f4f4 : 0xffffff)),
    ]);
    const woodColors = ['#5b3a24','#3d2a1d','#6e4b2e','#2f3336','#4a4f55','#7a5a3a'];
    out.push(instanced(frame,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.7}),houseDoors,atDoor));
    out.push(instanced(leaf,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.6}),houseDoors,atDoor,
      p=>woodColors[p[5]%woodColors.length]));
  }
  if (lobbyDoors.length) {
    const frame = assembly([
      part(1.9,2.7,.08,0,1.35,.04,metal),
      ...[-1,1].map(k=>part(.105,2.6,.15,k*.895,1.3,.075,metal)),
      part(1.9,.20,.15,0,2.6,.075,metal),
      part(1.72,.06,.06,0,2.16,.136,metal),
      part(.06,2.16,.06,.24,1.08,.136,metal),
      part(1.7,.13,.08,0,.065,.14,satin),
      ...[.82,1.42].map(y=>part(.027,.027,.095,.13,y,.165,satin)),
      part(.034,.78,.034,.13,1.12,.214,satin),
    ]);
    const pane = new THREE.BoxGeometry(1.7,2.5,.04).translate(0,1.25,.1);
    out.push(instanced(frame,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.4,metalness:.55}),lobbyDoors,atDoor));
    out.push(instanced(pane,new THREE.MeshStandardMaterial({color:0x26343b,roughness:.09,metalness:.4}),lobbyDoors,atDoor));
  }
  // rooftop machine rooms (stair/elevator housings)
  if (d.rooms.length) {
    const room = new THREE.BoxGeometry(2.6, 2.5, 2.8).translate(0, 1.25, 0);
    out.push(instanced(room, new THREE.MeshStandardMaterial({ color: 0xd6d3cc, roughness: 0.9 }), d.rooms, (p) => [p[0], p[1], p[2], p[3]]));
  }
  // water tanks: black plastic on houses, fibre-cement on buildings
  const smallT = d.tanks.filter((t) => t[3] === 0), bigT = d.tanks.filter((t) => t[3] === 1);
  if (smallT.length) {
    const g = new THREE.CylinderGeometry(0.55, 0.6, 1.15, 14).translate(0, 0.62, 0);
    out.push(instanced(g, new THREE.MeshStandardMaterial({ color: 0x1c1e20, roughness: 0.5 }), smallT, (p) => [p[0], p[1], p[2], 0]));
  }
  if (bigT.length) {
    const g = mergeGeometries([
      new THREE.CylinderGeometry(1.0, 1.0, 1.7, 16).translate(0, 1.45, 0),
      new THREE.BoxGeometry(1.8, 0.6, 1.8).translate(0, 0.3, 0),
    ].map((x) => x.toNonIndexed()));
    out.push(instanced(g, new THREE.MeshStandardMaterial({ color: 0xb9b8b2, roughness: 0.85 }), bigT, (p) => [p[0], p[1], p[2], 0]));
  }
  // AC units hung on apartment facades
  if (d.acs.length) {
    const g = new THREE.BoxGeometry(0.8, 0.55, 0.3).translate(0, 0.27, 0);
    out.push(instanced(g, new THREE.MeshStandardMaterial({ color: 0xe4e4e0, roughness: 0.6 }), d.acs, (p) => [p[0], p[1], p[2], p[3]]));
  }
  // shop awnings: fabric sloping down from the wall
  if (d.awnings.length) {
    const g = new THREE.BoxGeometry(1, 0.04, 1.2).rotateX(0.38).translate(0, 0, 0);
    const pal = ['#2f6b3f', '#a8322d', '#24496e', '#c9b48a', '#7b2d4b', '#e0dcd2'];
    out.push(instanced(g, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide }), d.awnings,
      (p) => [p[0], p[1], p[2], p[3], p[5]], (p) => pal[p[4] % pal.length]));
  }
  console.info('[bdetails] openings', houseDoors.length+lobbyDoors.length, 'rooms', d.rooms.length, 'tanks', d.tanks.length, 'acs', d.acs.length, 'awnings', d.awnings.length);
  return out;
}
