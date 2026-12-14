// Surveyed street elevations. Coordinates are metres along Verdi -> Rivera (s)
// and to the right of that axis (t). See pipeline/solano.md for evidence.
import * as THREE from 'three';

const origin = [-33.72234, 116.12997];
const north = [-0.59271852, 0.80540968];
function point(s, t) {
  return [origin[0] + s * north[0] + t * north[1],
          origin[1] + s * north[1] - t * north[0]];
}

const concrete = 0x998679, ivory = 0xd4cec0, shadow = 0x292729;
const steel = 0x515154, glass = 0x364551, rust = 0x933e30;

// Endpoints from projected LoD walls. Each builder works in its own wall plane.
// Positive depth points out into the street. No changes to roof or collision data.
const elevations = [
  [980, 34.8, -15.4, 44.1, -14.2, 13.3, apartments],
  [978, 25.5, -14.3, 34.7, -13.8, 10, redHouse],
  [982, 53.2, -10.6, 62.6, -10.6, 5.8, bakery],
  [870, 25.3, 14.5, 33.7, 14.4, 9.5, balconyHouse],
  [872, 34.6, 14.8, 44.6, 14.6, 7, ribbonHouse],
  [868, 7.5, 13.2, 14.8, 13.2, 8.9, hardware],
  [869, 16.7, 12.6, 23.9, 12.6, 7.25, salon],
  [873, 49.1, 14.1, 55.1, 13.5, 7, twinWindows],
  [874, 56.4, 14.5, 63.5, 14.5, 7.15, shutterHouse],
  [875, 63.4, 7.7, 69.9, 7.7, 3.35, kiosk],
  [876, 70.8, 13.2, 79, 13.9, 9.1, insetHouse],
  [879, 80.2, 13.9, 91.7, 15.2, 8.85, terrace],
  [981, 44.1, -14.4, 53.4, -14.2, 7.2, courtyard],
  [983, 62.6, -9.5, 71.7, -9.8, 4.3, butcher],
  [977, 7.5, -9.11, 18.22, -9.11, 4.97, bar],
  [977, 18.22, -9.11, 21.88, -9.12, 5.05, optical],
  [977, 21.9, -9.1, 25.2, -9.1, 5.85, opticalTower],
  [978, 25.2, -9.1, 33.8, -9.1, 4.05, deli],
  [980, 44.1, -14.2, 44.6, -22.5, 13.3, partyWall],
];

export function solanoDetails(city) {
  const boxes = [], panes = [], details = [], anchors = [];
  const {wall_pos: pos, wall_bld: ids} = city.arrays;
  // Check the actual segment, including elevation, in case a future export
  // renumbers parcels or replaces the mesh.
  const candidates = new Map(elevations.map(([id]) => [id, []]));
  for (let i = 0; i < ids.length; i++) candidates.get(ids[i])?.push(3 * i);
  for (const [id, s, t, end, offset, height, build] of elevations) {
    const [x, y] = point(s, t), [ex, ey] = point(end, offset);
    const base = city.buildings[id]?.[0];
    const matches = (a, b) => candidates.get(id).some(i =>
      Math.hypot(pos[i]-a, pos[i+1]-b, pos[i+2]-base-height) < 0.18);
    if (!matches(x, y) || !matches(ex, ey)) continue;
    const length = Math.hypot(ex-x, ey-y);
    const dx = (ex-x)/length, dy = (ey-y)/length, side = Math.sign(t);
    const angle = Math.atan2(dy, dx);
    // Dimensions use the bottom of each part and its centre in plan.
    function box(u, bottom, depth, w, h, d, color) {
      const matrix = new THREE.Matrix4().makeRotationY(angle);
      matrix.scale(new THREE.Vector3(w, h, d));
      matrix.setPosition(x + dx*u - side*dy*depth, base + bottom + h/2, -y - dy*u - side*dx*depth);
      (color === glass ? panes : boxes).push([matrix, color]);
    }
    function windowBay(u, z, w, h, depth, panes) {
      box(u,z,depth,w,h,.08,shadow);
      box(u,z+.06,depth+.05,w-.12,h-.12,.04,glass);
      for (let i=1; i<panes; i++) box(u-w/2+w*i/panes,z,depth+.09,.045,h,.05,steel);
      box(u,z-.06,depth+.06,w+.08,.08,.16,ivory);
    }
    function sign(text, z, depth, background, ink) {
      const canvas = document.createElement('canvas');
      canvas.width = 1024; canvas.height = 96;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = background; ctx.fillRect(0,0,1024,96);
      ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.font = 'bold italic 76px serif';
      ctx.fillText(text,512,72);
      ctx.font = 'bold 21px serif';
      ctx.fillText('PANADERÍA',155,42); ctx.fillText('TRADICIONAL',155,68);
      ctx.fillText('AUTÉNTICO',860,42); ctx.fillText('ARTESANO',860,68);
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(length,.86), new THREE.MeshStandardMaterial({map}));
      panel.rotation.y = angle + (side > 0 ? Math.PI : 0);
      panel.position.set(x+dx*length/2-side*dy*depth, base+z, -y-dy*length/2-side*dx*depth);
      details.push(panel);
    }
    build(box, windowBay, length, sign);
    anchors.push(id);
  }
  function batch(items, material, geometry) {
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    items.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new THREE.Color(color));
    });
    mesh.userData.solanoAnchors = anchors;
    mesh.castShadow = mesh.receiveShadow = true;
    details.push(mesh);
  }
  if (boxes.length) batch(boxes, new THREE.MeshStandardMaterial(), new THREE.BoxGeometry());
  if (panes.length) {
    // Share the simulator's sky environment. Recessed glass is darker near
    // the lintel and sill, where the opening admits less diffuse light.
    const geo = new THREE.BoxGeometry(1, 1, 1, 1, 6, 1);
    const vertices = geo.attributes.position;
    const tint = [];
    for (let i = 0; i < vertices.count; i++) {
      const y = Math.round((vertices.getY(i) + .5) * 6);
      const light = [.17, .39, .53, .66, .84, .67, .2][y];
      tint.push(light, light, light);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
    batch(panes, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: .14, metalness: .32, envMapIntensity: 1.1,
    }), geo);
  }
  return details;
}

function apartments(box, bay, w) {
  box(w/2,0,.08,w,13.28,.18,concrete);
  box(w/2,0,.2,w-.46,2.85,.1,0x59443a);
  for (const u of [1.83,7.04]) {
    for (let i=0; i<13; i++) box(u,.05+i*.16,.31,3.47,.145,.1,0x614134);
    for (let i=0; i<19; i++) box(u-1.62+i*.18,2.08,.32,.026,.78,.04,steel);
  }
  bay(4.15,.05,1.6,2.55,.31,2);
  for (const z of [3,6.2,9.4]) {
    box(w/2,z,.67,w,.26,1.36,concrete);
    for (const [u,width] of [[1.94,3.26],[7.35,3.44]]) {
      box(u,z+.26,.2,width,2.94,.09,shadow);
      bay(u,z+.27,width-.23,2.44,.29,3);
      box(u,z+1.26,1.31,width,.055,.08,steel);
      for (let j=-1; j<=1; j++) {
        box(u+j*width/3,z+.28,1.29,width/3-.035,.94,.05,0x89949b);
      }
    }
  }
  for (const u of [.15,3.67,5.48,w-.15]) box(u,2.9,.69,.29,10.28,1.35,concrete);
  box(4.55,1.5,1.24,1.48,11.3,.17,shadow);
  for (let i=0; i<81; i++) box(4.55,1.5+.14*i,1.38,1.5,.047,.17,0xaaaaa6);
  box(w/2,12.6,.69,w,.68,1.4,concrete);
}

function redHouse(box, bay, w) {
  box(w/2,4,.2,w,5.95,.43,rust);
  box(2.52,6.3,.44,5,3.52,.16,ivory);
  bay(2.7,7.2,2.95,1.42,.56,2);
  bay(6.93,7.08,2.41,1.75,.48,2);
  bay(6.93,4.35,2.41,1.6,.48,3);
  box(2.5,6,.91,5,.22,1.84,ivory);
  box(2.5,6.2,1.72,5,.68,.15,rust);
  box(2.5,6.88,1.72,5,.08,.19,ivory);
  box(w/2,9.86,.8,w+.17,.16,1.72,ivory);
  box(w/2,10,1.62,w+.17,.11,.15,rust);
}

function bakery(box, bay, w, sign) {
  box(w/2,0,.09,w,5.79,.2,0xb39c7d);
  bay(w/2,.06,w-.6,2.97,.24,6);
  box(w/2,2.57,.4,w-.64,.08,.14,0xe6d1a8);
  box(w/2,.12,.4,w-.64,.13,.14,steel);
  box(w/2,2.86,1.26,w,.25,2.54,0x705446);
  box(w/2,3.06,2.39,w,.86,.27,0xc5ac89);
  sign('Las Brisas',3.49,2.55,'#d6bf9a','#762e28');
  for (let i=0; i<7; i++) box(w/2,2.36+i*.073,.4,w-.24,.052,.08,steel);
}

function partyWall(box, bay, w) {
  box(w/2,0,.08,w+.05,13.3,.2,0xbdb6aa);
}

function balconyHouse(box, bay, w) {
  box(w/2,0,.12,w,9.46,.28,ivory);
  for (const z of [3.2,6.24]) {
    // Roofer includes the lower balcony in the volume up to 6.4 m.
    const lower = z < 6;
    if (lower) box(w/2,z,1.66,w,3.04,.53,0x796b5a);
    bay(w/2,z+.22,w-1.34,2.38,lower ? 1.95 : .36,5);
    box(w/2,z,lower ? 1.18 : .98,w,.24,lower ? 2.38 : 2,ivory);
    box(w/2,z+1.28,lower ? 2.31 : 1.94,w,.08,.1,steel);
    for (let i=0; i<48; i++) box((i+.5)*w/48,z+.21,lower ? 2.31 : 1.94,.035,1.07,.05,shadow);
  }
  box(w/2,9.16,.94,w,.32,1.92,ivory);
  for (const u of [.2,w-.2]) box(u,3.18,.88,.4,6.28,1.8,ivory);
  for (const u of [.14,w-.14]) box(u,0,1,.28,3.2,2,steel);
  bay(w/2,.1,w-.56,2.55,1.97,5);
  box(w/2,2.65,2,w,.63,.24,0x282622);
}

function ribbonHouse(box, bay, w) {
  box(w/2,0,.09,w,6.96,.2,0xcccac0);
  box(w/2,3.16,.37,w,.45,.78,ivory);
  bay(w/2,4.05,w-.74,1.72,.24,7);
  for (const u of [2.5,7.5]) bay(u,.08,4.23,2.76,.23,3);
  box(w/2,6.65,.21,w,.13,.44,0x989993);
}

function deli(box, bay, w) {
  box(w/2,0,.09,w,4.03,.22,0x555555);
  bay(w*.44,.07,w*.81,2.53,.24,4);
  box(w-.71,0,.28,1.16,2.55,.12,0x513126);
  box(w/2,2.57,.66,w,.18,1.4,0x1d483e);
  box(w/2,2.74,1.23,w,.6,.26,0x313536);
  for (const h of [2.76,3.29]) box(w/2,h,1.38,w,.045,.035,0x94daaa);
}

function bar(box, bay, w) {
  box(w/2,0,.1,w,4.92,.25,0x574c41);
  box(w/2,2.98,.56,w,.62,1.16,0x302822);
  bay(w/2,.2,w-.6,2.65,.28,4);
  for (let i=0; i<10; i++) box(w/2,2+i*.092,.43,w-.58,.078,.08,0x464340);
}

function optical(box, bay, w) {
  box(w/2,0,.13,w,5,.28,0x47423d);
  bay(w/2,.11,w-.51,2.67,.32,3);
  box(w/2,2.81,.49,w,.58,.99,0x272421);
  box(w*.74,3.38,.29,w*.36,1.62,.32,ivory);
}

function opticalTower(box, bay, w) {
  box(w/2,0,.09,w,5.82,.22,ivory);
  bay(w/2,.12,w-.55,2.52,.26,2);
  box(w/2,2.72,.38,w,.48,.78,shadow);
  bay(w/2,3.42,1.57,1.93,.24,1);
}

function courtyard(box, bay, w) {
  box(w/2,0,.14,w,7.16,.32,0xb8ac98);
  bay(w/2,4.12,w-.62,1.97,.35,4);
  box(w/2,4,.64,w,.18,1.3,ivory);
  // Separate sliding gate on the street line (Mapillary 916750812226850).
  box(w*.67,0,4.87,w*.66,.76,.33,0x776051);
  for (let i=0; i<12; i++) box(w/2,.05+i*.19,4.9,w,.175,.1,0x6f3824);
  for (const u of [.12,w*.34,w-.12]) box(u,0,4.98,.14,2.46,.16,steel);
}

function butcher(box, bay, w) {
  box(w/2,0,.12,w,4.28,.27,0x958575);
  bay(w*.25,.1,w*.46,2.6,.31,3);
  bay(w*.75,.1,w*.44,2.6,.31,3);
  box(w*.25,2.76,.67,w*.5,.82,1.4,0x746038);
  box(w*.75,2.76,.59,w*.5,.82,1.24,0x282624);
  for (let i=0; i<6; i++) box(w*.75,2.81+i*.137,1.23,w*.5,.035,.04,steel);
}

function hardware(box, bay, w) {
  box(w/2,2,.15,w,6.88,.32,0x726c62);
  for (const u of [1.78,5.46]) bay(u,6,2.39,1.67,.38,2);
  box(w/2,5.4,.43,w,.24,.94,0x48413c);
  box(w*.62,1.8,2.85,4.15,3.5,.39,0x736758);
  bay(w*.62,2,3.95,2.53,3.12,3);
  box(w*.62,4.66,3.23,4.31,.67,.61,0x263044);
}

function salon(box, bay, w) {
  box(w/2,1.6,.1,w,5.62,.26,ivory);
  bay(w/2,1.79,w-.77,2.38,.31,3);
  box(w/2,4.19,.88,w,.13,1.78,steel);
  bay(w/2,4.5,w-.85,1.33,.26,4);
  box(w/2,5.9,.3,w,1.3,.64,0x343535);
  box(w/2,5.92,.65,w-.09,1.25,.08,0xd6d3c9);
}

function twinWindows(box, bay, w) {
  box(w/2,0,.46,w,6.94,1,ivory);
  for (const u of [w*.27,w*.73]) bay(u,3.68,w*.39,2.29,1.06,1);
  bay(w/2,.13,w-.71,2.59,1.04,3);
  box(w/2,2.8,1.25,w,.43,.8,0x97884c);
  box(w/2,3.38,1.27,w,.14,.77,ivory);
}

function shutterHouse(box, bay, w) {
  box(w/2,0,.82,w,7.11,1.69,0xc0b5a8);
  box(w/2,0,1.68,w-.4,3.2,.12,0x74382b);
  box(w/2,3.25,1.88,w,.22,.58,steel);
  for (const u of [w*.29,w*.71]) {
    bay(u,3.7,2.36,2.25,1.79,2);
    box(u,4.13,1.94,2.28,1.82,.07,0xb6ada0);
  }
}

function kiosk(box, bay, w) {
  box(w/2,0,.3,w,3.27,.64,0xb09b79);
  bay(w/2,.09,w-.48,2.43,.75,4);
  box(w/2,2.57,1,w,.66,.82,0x564735);
  box(w/2,2.49,1.04,w,.08,1.34,0xb39051);
}

function insetHouse(box, bay, w) {
  box(w/2,1.5,.58,w,7.55,1.22,0xb2a89d);
  bay(w*.45,6.07,4.78,1.99,1.29,2);
  box(w/2,5.67,1.36,w,.19,.49,steel);
  bay(w/2,1.75,w-.85,3.52,1.34,4);
}

function terrace(box, bay, w) {
  box(w/2,1.12,.15,w,7.69,.37,0xcdc9b9);
  bay(w/2,1.35,w-.57,3.57,2.97,6);
  box(w/2,5.2,1.67,w,.27,3.35,ivory);
  for (const h of [5.62,5.96,6.31]) box(w/2,h,3.28,w,.045,.055,steel);
  for (let i=0; i<10; i++) box((i+.5)*w/10,5.45,3.28,.05,.87,.055,steel);
  box(w/2,1.17,4.1,w,.89,.25,0x683c32);
  for (let i=0; i<38; i++) box((i+.5)*w/38,2,4.1,.033,2.27,.045,shadow);
}
