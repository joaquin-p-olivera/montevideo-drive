import { exteriorMaterial, PLASTER, BRICK, TIMBER, METAL } from './exterior.js';
import { shopGlass } from './shop-glass.js';
// Surveyed street elevations. Coordinates are metres along Verdi -> Rivera (s)
// and to the right of that axis (t). See pipeline/solano.md for evidence.
import { shopSigns } from './solano-signs.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const origin = [-33.72234, 116.12997];
const north = [-0.59271852, 0.80540968];
function point(s, t) {
  return [origin[0] + s * north[0] + t * north[1],
          origin[1] + s * north[1] - t * north[0]];
}

const concrete = 0x998679, ivory = 0xd4cec0, shadow = 0x292729;
const railingGlass = 0x8294a1;
const steel = 0x515154, glass = 0x364551, rust = 0x933e30;

// Endpoints from projected LoD walls. Each builder works in its own wall plane.
// Positive depth points out into the street. No changes to roof or collision data.
const elevations = [
  // Transverse streets can override the outward normal and the far eave.
  [868, 6.7, 13.4, 6.8, 22.2, 8.9, verdiCorner, -1, 8],
  [868, 6.8, 22.2, 6.9, 31, 8, verdiCorner, -1],
  [745, -5.1, 193, -5.2, 207.4, 25.7, verdiBands, 1, 25.8],
  [864, 128.2, -16.5, 143.8, -11.7, 75.7, towerLobby],
  [597, 173, 7.7, 191, 7.4, 13.8, brickHall],
  [597, 191, 7.4, 210.1, 7, 13.8, brickEntrance, 1, 14.3],
  [856, 126.1, -88, 127.3, -71.9, 25.5, riveraBrick, -1, 25.6],
  [879, 91.9, 15.8, 89.9, 21.6, 8.8, orangeCorner, 1],
  [1201, -56, -13.6, -49.5, -13.4, 4.4, hedgeHouse, -1, 4.5],
  [1203, -49.5, -13.5, -42.9, -13.1, 4.8, garageHouse],
  [1050, -68.1, 12.3, -59.4, 12.2, 7.2, archHouse],
  [1208, -20, -13.8, -7.1, -13.8, 7.2, iceCream],
  [1047, -33.6, 14.2, -13.5, 14, 8.4, greyBlock],
  [1196, -67.4, -15.1, -58.9, -14.5, 10.7, pairedFlats],
  [1193, -76, -15.5, -67.7, -14.2, 10.9, pairedFlats],
  [1189, -85.1, -12.7, -76.2, -12.6, 7.2, redBay],
  [1187, -93.2, -12.8, -85.4, -12.3, 8, parkHouse],
  [1209, -176.1, 13.9, -145.9, 13, 16.9, seafront],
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

function addRetailCorner(city, ground, rows) {
  // The exported mesh has a gap here. The orthophoto shows one continuous
  // low roof, with retail on both streets. Never cover a replacement mesh.
  const infill = [], correction = [];
  for (let i = 0; i < ground.roofTop.length; i++) {
    const x = (i % ground.nx + .5)*ground.cell - ground.w/2 - origin[0];
    const y = ground.h/2 - (Math.floor(i/ground.nx) + .5)*ground.cell - origin[1];
    const s = x*north[0] + y*north[1], t = x*north[1] - y*north[0];
    if (s >= 69 && s <= 102 && t < -7 && t > -38) correction.push([i,s,t]);
    if (s >= 73 && s <= 94 && t >= -29 && t <= -11) infill.push(i);
  }
  if (infill.length && infill.every(i => !ground.roofTop[i])) {
    // A roof plateau at 18.3 m leaked into the exported DTM here. Bound
    // the sidewalk by the adjacent road grade, retaining the 15 cm curb.
    const grade = (s,t) => ground.heightAt(...point(s,-4)) + .16 + Math.max(0,-t-11)*.018;
    const base = grade(86,-11);
    ground.height = ground.height.slice();
    ground.roofTop = ground.roofTop.slice();
    ground.flags = ground.flags.slice();
    const inInfill = new Set(infill);
    for (const [k,s,t] of correction) {
      if (!ground.roofTop[k]) ground.height[k] = Math.min(ground.height[k], grade(s,t));
      // Sidewalk around the shops has no IM mesh: mark it paved so the terrain shows plain paving,
      // not the orthophoto of the roof that leaked into the DTM.
      if (!inInfill.has(k)) ground.flags[k] |= 4;
    }
    // Curb vertices share XY but not Z. Apply the same displacement to
    // the upper and lower vertices so the curb keeps its vertical face.
    for (const key of ['curb_pos', 'sidewalk_pos']) {
      const points = city.arrays[key] = city.arrays[key].slice();
      const shifts = new Map(), affected = [];
      for (let k=0; k<points.length; k+=3) {
        const x = points[k]-origin[0], y = points[k+1]-origin[1];
        const s = x*north[0] + y*north[1], t = x*north[1] - y*north[0];
        if (s<69 || s>102 || t>=-7 || t<=-38) continue;
        const xy = points[k] + ',' + points[k+1];
        shifts.set(xy, Math.max(shifts.get(xy) ?? 0, points[k+2] - grade(s,t) - .02));
        affected.push([k,xy]);
      }
      for (const [k,xy] of affected) points[k+2] -= shifts.get(xy);
    }
    // The IM sidewalk layer has no polygon in front of the Rivera side of the shops: pave it with the
    // same sidewalk mesh, from the shop front to just short of the curb, following the corrected grade.
    {
      const pos = Array.from(city.arrays.sidewalk_pos), idx = Array.from(city.arrays.sidewalk_idx);
      const S0 = 94.12, S1 = 100.2, T0 = -37, T1 = -10.6, step = .5;
      const ns = Math.ceil((S1 - S0) / step), nt = Math.ceil((T1 - T0) / step);
      const first = pos.length / 3;
      for (let j = 0; j <= nt; j++) for (let i = 0; i <= ns; i++) {
        const [px, py] = point(S0 + (S1 - S0) * i / ns, T0 + (T1 - T0) * j / nt);
        pos.push(px, py, ground.heightAt(px, py) + .03);
      }
      for (let j = 0; j < nt; j++) for (let i = 0; i < ns; i++) {
        const a = first + j * (ns + 1) + i, b = a + 1, c = a + ns + 1, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
      city.arrays.sidewalk_pos = Float32Array.from(pos);
      city.arrays.sidewalk_idx = Uint32Array.from(idx);
    }
    rows.push([null,73,-11,84,-11,4.4,shops,-1,4.4,base],
              [null,84,-11,94,-11,4.8,express,-1,4.8,base],
              [null,94,-29,94,-11,4.8,expressSide,1,4.8,base]);
    for (const i of infill) ground.roofTop[i] = Math.ceil(base + 4.8);
  }
}

export function solanoDetails(city, ground, night = {value: 0}) {
  const openings = [];
  const boxes = [], panes = [], signs = [], details = [], anchors = [];
  const {wall_pos: pos, wall_bld: ids} = city.arrays;
  // Check the actual segment, including elevation, in case a future export
  // renumbers parcels or replaces the mesh.
  const candidates = new Map(elevations.map(([id]) => [id, []]));
  for (let i = 0; i < ids.length; i++) candidates.get(ids[i])?.push(3 * i);
  const matches = (id, a, b, h) => candidates.get(id).some(i =>
    Math.hypot(pos[i]-a, pos[i+1]-b, pos[i+2]-city.buildings[id][0]-h) < 0.18);
  const rows = elevations.filter(([id,s,t,end,offset,h,,,endHeight = h]) =>
    matches(id, ...point(s,t), h) && matches(id, ...point(end,offset), endHeight));
  if (rows.some(([id]) => id === 983)) addRetailCorner(city, ground, rows);

  for (const [id, s, t, end, offset, , build, side = Math.sign(t), , z] of rows) {
    const [x, y] = point(s, t), [ex, ey] = point(end, offset);
    const base = z ?? city.buildings[id]?.[0];
    const length = Math.hypot(ex-x, ey-y);
    const dx = (ex-x)/length, dy = (ey-y)/length;
    const angle = Math.atan2(dy, dx);
    // Dimensions use the bottom of each part and its centre in plan.
    function box(u, bottom, depth, w, h, d, color, finish) {
      if (finish === undefined) {
        const wall = w > .6 && h > .55 && color !== shadow;
        finish = color === steel ? METAL : (wall ? PLASTER : 0);
      }
      const matrix = new THREE.Matrix4().makeRotationY(angle);
      matrix.scale(new THREE.Vector3(w, h, d));
      matrix.setPosition(x + dx*u - side*dy*depth, base + bottom + h/2, -y - dy*u - side*dx*depth);
      (color === glass || color === railingGlass ? panes : boxes).push([matrix, color, finish, u-w/2, bottom]);
    }
    function windowBay(u, z, w, h, depth, panes, tint, display = false) {
      box(u,z,depth,w,h,.08,shadow);
      if (tint) {
        openings.push({width:w-.12, height:h-.12, tint, display,
          angle: angle+(side>0 ? Math.PI : 0),
          position: [x+dx*u-side*dy*(depth+.07),base+z+h/2,-y-dy*u-side*dx*(depth+.07)]});
        for (const edge of [-1,1]) {
          box(u+edge*(w/2-.035),z,depth+.09,.07,h,.1,steel);
          box(u,z+h/2+edge*(h/2-.035),depth+.09,w,.07,.1,steel);
        }
      } else box(u,z+.06,depth+.05,w-.12,h-.12,.04,glass);
      for (let i=1; i<panes; i++) box(u-w/2+w*i/panes,z,depth+.09,.045,h,.05,steel);
      box(u,z-.06,depth+.06,w+.08,.08,.16,ivory);
    }
    function sign(text, z, depth, background, ink, u=length/2, width=length, height=.86) {
      signs.push({text, background, ink, width, height, angle: angle+(side>0 ? Math.PI : 0),
        position: [x+dx*u-side*dy*depth, base+z, -y-dy*u-side*dx*depth]});
    }
    const threshold = () => ground.heightAt(...point((s+end)/2,(t+offset)/2-side*.6)) - base;
    build(box, windowBay, length, sign, threshold);
    if (id === 864 && matches(id, ...point(123.6, -24.8), 75.7)) {
      details.push(...cornerBalconies(city.buildings[id]));
    }
    if (id !== null) anchors.push(id);
  }
  const rivera = rows.find(([id,,,,,,build]) => id === null && build === expressSide);
  if (rivera) details.push(...gridoDisc(rivera, ground, night));
  if (signs.length) details.push(shopSigns(signs, night));
  if (openings.length) details.push(shopGlass(openings, night));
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
  if (boxes.length) {
    const geo = new THREE.BoxGeometry();
    const data = new Float32Array(boxes.length*3);
    boxes.forEach((item,i) => data.set(item.slice(2),i*3));
    geo.setAttribute('finishData', new THREE.InstancedBufferAttribute(data,3));
    batch(boxes, exteriorMaterial(), geo);
  }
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
    for (let i=0; i<13; i++) box(u,.05+i*.16,.31,3.47,.145,.1,0x614134,TIMBER);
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
        box(u+j*width/3,z+.28,1.29,width/3-.035,.94,.05,railingGlass);
        box(u+j*width/3,z+.27,1.32,width/3-.02,.044,.055,steel);
      }
    }
  }
  for (const u of [.15,3.67,5.48,w-.15]) box(u,2.9,.69,.29,10.28,1.35,concrete);
  // Vertical supports behind the louvres and coping along the roofline.
  for (const u of [3.86,4.55,5.24]) box(u,1.5,1.34,.04,11.3,.05,steel);
  box(w/2,13.26,.71,w+.1,.075,1.46,steel);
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
  // Two narrow entrances flank the central display. The older lateral
  // confirms the brick jambs and the 2026 oblique view shows the shutter.
  const frame = 0xb3afa4;
  for (const u of [.36,1.94,w-2.04,w-.36]) {
    box(u,-.12,.31,.45,3.17,.39,0x864932,BRICK);
  }
  for (const u of [1.13,w-1.19]) {
    bay(u,.07,1.1,2.38,.29,1,0xffd598);
    for (const edge of [-.52,.52]) box(u+edge,.07,.4,.064,2.4,.11,frame);
    box(u,.13,.42,1.07,.22,.08,frame);
    box(u+.32,.9,.48,.032,.49,.062,steel);
    box(u,2.47,.38,1.16,.31,.1,shadow);
  }
  bay(w/2,.25,w-4.29,2.22,.26,3,0xffd598,true);
  // Scalloped trim visible below the raised shutter.
  for (let i=0; i<72; i++) {
    const h = .093+.05*Math.cos(i*Math.PI/4);
    box(2.15+(w-4.3)*(i+.5)/72,2.36-h,.45,(w-4.3)/72+.001,h,.026,0xc4ac8e);
  }
  box(w/2,.07,.36,w-4.27,.28,.29,0x674e3a);
  for (const u of [2.19,w-2.19]) box(u,.24,.43,.085,2.21,.12,frame);
  box(w/2,.99,.38,w-4.36,.045,.04,frame);
  for (const u of [3.81,5.54]) box(u,.28,.42,.055,2.17,.08,frame);
  for (const h of [4.26,5.52]) box(w/2,h,.27,w,.12,.47,0x8e5339);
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

function deli(box, bay, w, sign) {
  sign('FIAMBRERÍA SAN PEDRO',3.02,1.4,'#27443d','#f8f1d9',w/2,w-.12,.46);
  box(w/2,0,.09,w,4.03,.22,0x555555);
  bay(w*.44,.07,w*.81,2.53,.24,4,0xfff1bf,true);
  box(w-.71,0,.28,1.16,2.55,.12,0x513126);
  box(w/2,2.57,.66,w,.18,1.4,0x1d483e);
  box(w/2,2.74,1.23,w,.6,.26,0x313536);
  for (const u of [w*.14,w*.86]) {
    box(u,3.38,.8,.045,.045,1.57,steel);
    box(u,3.33,1.55,.32,.12,.19,shadow);
  }
  for (const h of [2.76,3.29]) box(w/2,h,1.38,w,.045,.035,0x94daaa);
}

function bar(box, bay, w) {
  box(w/2,0,.1,w,4.92,.25,0x574c41);
  box(w/2,2.98,.56,w,.62,1.16,0x302822);
  bay(w/2,.2,w-.6,2.65,.28,4);
  for (let i=0; i<10; i++) box(w/2,2+i*.092,.43,w-.58,.078,.08,0x464340);
}

function optical(box, bay, w, sign) {
  sign('ÓPTICA',3.1,1.01,'#282421','#f3eee3',w/2,w-.1,.55);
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
  for (let i=0; i<12; i++) box(w/2,.05+i*.19,4.9,w,.175,.1,0x6f3824,TIMBER);
  for (const u of [.12,w*.34,w-.12]) box(u,0,4.98,.14,2.46,.16,steel);
}

function butcher(box, bay, w, sign) {
  sign('HURACÁN',3.17,1.39,'#71613e','#ffefd0',w*.25,w*.49,.8);
  sign('ACTITUD',3.17,1.29,'#232323','#f4e9db',w*.75,w*.49,.65);
  box(w/2,0,.12,w,4.28,.27,0x958575);
  bay(w*.25,.1,w*.46,2.6,.31,3,0xffebc8,true);
  bay(w*.75,.1,w*.44,2.6,.31,3,0xffbc6a);
  box(w*.25,2.76,.67,w*.5,.82,1.4,0x746038);
  box(w*.75,2.76,.59,w*.5,.82,1.24,0x282624);
  // Folded canopy below the black lettering, Mapillary 1861327531098149.
  for (let i=0; i<10; i++) {
    box(w*.75,2.69-.048*i,1.18+.077*i,w*.5,.064,.099,0x242527);
  }
  box(w*.75,2.15,1.9,w*.5,.14,.06,0x202123);
  box(w*.25,2.79,1.4,w*.47,.077,.03,0xb48c39);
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

function salon(box, bay, w, sign, threshold) {
  sign('OLAPLEX',6.53,.71,'#deded9','#333634',w/2,w-.14,1.17);
  box(w/2,1.6,.1,w,5.62,.26,ivory);
  const sill = Math.max(1.79, Math.min(2.24, threshold()+.08));
  box(w/2,sill-.26,.44,w-.34,.26,.86,0x706d68);
  bay(w/2,sill,w-.77,4.17-sill,.31,3,0xe0edff);
  for (const u of [.3,w-.3]) box(u,1.68,.46,.17,2.52,.35,0x333638);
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
  box(w/2,1.12,.15,w,7.69,.37,0xca7938);
  for (const u of [2.2,6,9.6]) bay(u,5.8,1.53,1.96,.48,2);
  bay(w/2,1.35,w-.57,3.57,2.97,6);
  box(w/2,5.2,1.67,w,.27,3.35,ivory);
  for (const h of [5.62,5.96,6.31]) box(w/2,h,3.28,w,.045,.055,steel);
  for (let i=0; i<10; i++) box((i+.5)*w/10,5.45,3.28,.05,.87,.055,steel);
  box(w/2,4.73,3.13,w,.74,.54,0x948d80);

}

function verdiCorner(box, bay, w) {
  box(w/2,.45,.08,w,7.51,.2,0x7d7366);
  box(w/2,5.14,.44,w,.23,.92,0x524841);
  for (const u of [w*.24,w*.75]) {
    bay(u,5.59,2.4,1.8,.28,2);
    bay(u,2.36,2.32,2.31,.34,3);
  }
  for (let i=0; i<34; i++) box((i+.5)*w/34,2,1.17,.033,2.49,.05,steel);
}

function verdiBands(box, bay, w) {
  box(w/2,0,.09,w,25.64,.21,0xbdbfc2);
  box(w/2,0,.22,w,3.75,.36,0x646770);
  for (let j=0; j<7; j++) {
    const z = 3.76+j*3.1;
    box(w/2,z,.43,w,.68,.91,0x93989e);
    for (const u of [3.4,10.87]) bay(u,z+.8,4.81,1.93,.36,3);
  }
}

function brickHall(box, bay, w) {
  box(w/2,0,.42,w,13.75,1,0x873e2f,BRICK);
  box(w/2,1.03,1,w,.55,.24,ivory);
  for (const u of [w*.24,w*.76]) bay(u,1.79,w*.45,3.08,1.06,5);
  for (const z of [3.1,4.89,10.74]) box(w/2,z,1.22,w,.082,.11,ivory);
}

function brickEntrance(box, bay, w) {
  box(w/2,0,.31,w,13.74,.72,0x803d2f,BRICK);
  for (const u of [w*.16,w*.84]) {
    box(u,.04,.77,4.6,9.72,.21,0xbca58a);
    for (const z of [.26,4.22,7.67]) bay(u,z,4.36,2.86,.94,3);
  }
  const mid = w/2;
  box(mid,0,.84,5.64,6.01,.38,0xc5b59e);
  bay(mid,.12,3.29,4.56,1.15,2);
  for (const h of [4.82,5.78,6.12]) box(mid,h,1.13,6,.17,.78,ivory);
}

function riveraBrick(box, bay, w) {
  box(w/2,0,.6,w,25.49,1.28,0x9c4836,BRICK);
  bay(w/2,.24,w-1,3.21,1.41,7);
  for (let j=0; j<7; j++) {
    const z = 3.76+j*3.06;
    for (const u of [w*.27,w*.73]) {
      box(u,z,1.31,5.63,3,.19,0xc8bead);
      bay(u,z+.53,5.21,1.89,1.6,4);
      box(u,z+.32,1.73,5.67,.18,.79,0x625e58);
    }
  }
}

function orangeCorner(box, bay, w, sign) {
  box(w/2,-.6,.18,w,9.37,.45,0xc77937);
  box(w/2,-.6,.32,w,1.93,.53,0x685c51);
  bay(w/2,1.31,w-.35,3.4,.54,4);
  bay(w/2,5.78,2.28,2.05,.55,2);
  box(w/2,4.69,1.02,w,.88,2.1,0xaea89d);
  sign('laika',5.13,2.09,'#bcb6a9','#423f40');
  for (const z of [5.77,6.13,6.52]) box(w/2,z,1.96,w,.043,.06,ivory);
  for (let i=0; i<6; i++) box((i+.5)*w/6,5.51,1.96,.04,1,.05,ivory);
}

function iceCream(box, bay, w, sign) {
  box(w/2,0,.08,w,7.16,.21,ivory);
  for (const u of [1.89,5.88,10.56]) {
    bay(u,4.45,1.86,1.63,.31,2);
    box(u,4.66,.45,1.78,1.42,.07,0xb2afa7);
  }
  bay(w/2,.17,w-.9,2.73,.3,6);
  box(w/2,2.94,.73,w,.91,1.51,0x25241f);
  sign('Bocatti',3.39,1.51,'#25241f','#f5efe3');
  box(w/2,6.89,.3,w,.18,.66,ivory);
}

function greyBlock(box, bay, w) {
  box(w/2,0,.57,w,8.36,1.21,0x736f67);
  for (let j=0; j<5; j++) {
    const u = (j+.5)*w/5;
    bay(u,4.91,2.68,1.84,1.31,3);
    bay(u,.91,2.36,2.55,1.3,3);
    for (let k=-5; k<=5; k++) box(u+.2*k,.91,1.54,.035,2.56,.06,steel);
  }
  box(w/2,4.08,1.44,w,.28,.66,0x454340);
}

function pairedFlats(box, bay, w) {
  box(w/2,0,.62,w,10.68,1.35,0xa6947d);
  for (let i=0; i<3; i++) {
    const z = 1.1+3.12*i;
    bay(w*.3,z,3.67,2.43,1.44,3);
    bay(w*.8,z,2.66,2.43,1.44,2);
    box(w*.31,z-.21,1.96,w*.61,.21,1.43,ivory);
    box(w*.31,z+.93,2.62,w*.61,.057,.08,steel);
    for (let k=0; k<17; k++) box((k+.5)*w*.61/17,z,2.62,.035,.94,.045,steel);
  }
}

function redBay(box, bay, w) {
  box(w/2,0,.14,w,7.15,.34,0x88847e);
  box(w/2,3.36,.58,w,3.77,1.24,rust);
  for (const u of [w*.25,w*.75]) {
    bay(u,4.27,2.88,1.84,1.35,2);
    bay(u,.18,3.41,2.86,.41,3);
  }
}

function parkHouse(box, bay, w) {
  box(w/2,0,.44,w,7.97,.94,0xaf9e8c);
  bay(w/2,4.27,w-.64,2.37,1.03,4);
  box(w/2,3.87,1.43,w,.28,1.39,ivory);
  bay(w/2,.26,w-.83,2.93,1.08,4);
  for (let i=0; i<26; i++) box((i+.5)*w/26,4.13,2.08,.033,.96,.04,steel);
  box(w/2,5.09,2.08,w,.06,.07,steel);
}

function seafront(box, bay, w) {
  box(w/2,0,.21,w,16.88,.47,0xdacbb4);
  for (let j=0; j<5; j++) {
    const z = .63+j*3.26;
    for (let i=0; i<7; i++) bay((i+.5)*w/7,z,2.52,1.78,.56,2);
    if (j<2) continue;
    box(w*.7,z-.42,1.13,w*.58,.28,2.33,ivory);
    box(w*.7,z+.66,2.24,w*.58,.1,.09,ivory);
    for (let k=0; k<56; k++) box(w*(.41+.58*(k+.5)/56),z-.18,2.24,.062,.89,.067,ivory);
  }
}

// Round Grido sign on a short arm at the corner end of the Rivera facade, faces along the street.
function gridoDisc(row, ground, night) {
  const [, s, t, end, offset, , , side, , base] = row;
  const [x0, y0] = point(s, t), [x1, y1] = point(end, offset);
  const w = Math.hypot(x1 - x0, y1 - y0), dx = (x1 - x0) / w, dy = (y1 - y0) / w;
  const u = w - 0.9, out = 0.95;
  const x = x0 + dx * u - side * dy * out, y = y0 + dy * u + side * dx * out;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  g.fillStyle = '#0a4fa3'; g.beginPath(); g.arc(128, 128, 126, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = 10; g.beginPath(); g.arc(128, 128, 112, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#ffffff'; g.font = 'bold italic 78px sans-serif'; g.textAlign = 'center'; g.fillText('Grido', 128, 154);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.MeshStandardMaterial({ map, roughness: .4 });
  face.onBeforeCompile = shader => {
    shader.uniforms.shopNight = night;
    shader.fragmentShader = 'uniform float shopNight;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * shopNight * .7;');
  };
  const rim = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: .5 });
  // Two lettered faces (one per direction of travel) on a thin white rim; plane normals run along the facade.
  const theta = Math.atan2(dx, -dy);
  const faces = [0, Math.PI].map(turn => {
    const c = new THREE.CircleGeometry(.48, 40);
    c.translate(0, 0, .051);
    c.rotateY(theta + turn);
    return c;
  });
  const ring = new THREE.CylinderGeometry(.48, .48, .1, 40, 1, true);
  ring.rotateX(Math.PI / 2);
  ring.rotateY(theta);
  const disc = new THREE.Mesh(mergeGeometries([...faces, ring].map(q => q.toNonIndexed()), true), [face, face, rim]);
  disc.position.set(x, base + 3.05, -y);
  disc.name = 'Grido disc';
  // Bracket from the fascia to the top of the disc.
  const armGeo = new THREE.BoxGeometry(out + .1, .06, .06);
  armGeo.translate(-(out + .1) / 2, 0, 0);
  armGeo.rotateY(Math.atan2(side * dx, -side * dy));
  const arm = new THREE.Mesh(armGeo, new THREE.MeshStandardMaterial({ color: 0x2b2b2e, roughness: .6, metalness: .4 }));
  arm.position.set(x, base + 3.55, -y);
  arm.name = 'Grido arm';
  disc.castShadow = arm.castShadow = true;
  return [disc, arm];
}

// Approximate retail envelope from the orthophoto, independent of the IM mesh.
function shops(box, bay, w, sign) {
  box(w/2,-.85,-9,w,5.25,18,0x897460);
  for (const u of [w*.25,w*.75]) bay(u,.02,w*.44,2.86,.24,3);
  box(w*.25,2.88,.72,w*.5,.83,1.51,0x423931);
  box(w*.75,2.88,.72,w*.5,.83,1.51,0x903636);
  // Pharmacy on the first bay; the letters stay clear of the pier between the bays.
  sign('Farmashop',3.3,1.49,'#423931','#ffffff',w*.25,w*.5-.5,.62);
}

function express(box, bay, w, sign) {
  box(w/2,-.85,-9,w,5.65,18,ivory);
  bay(w/2,.1,w-.81,2.87,.23,4);
  box(w/2,3.07,.32,w,1.71,.73,0x29292c);
  sign('TaTa express',3.61,.71,'#c8102e','#ffffff',w/2,w-1.2,.86);
}

function expressSide(box, bay, w, sign, threshold) {
  box(w/2,3.07,.32,w,1.71,.73,0x29292c);
  // Sill just above the sidewalk at mid facade (it used to stand on a 30 cm plinth along Rivera).
  const sill = Math.max(.05, Math.min(.3, threshold() + .08));
  bay(w/2,sill,w-1.6,2.82-sill,.16,6);
  // Rivera side: supermarket name along the band, ice-cream shop at the corner.
  sign('TaTa',3.61,.71,'#29292c','#ffffff',w*.38,4.2,.8);
  sign('Grido',3.61,.71,'#0a4fa3','#ffffff',w-2.4,3.6,.8);
}

function towerLobby(box, bay, w) {
  bay(w/2,.55,w-.52,3.07,.27,7);
  box(w/2,3.67,.52,w,.64,1.14,0x224572);
  for (const u of [.32,w/2,w-.32]) box(u,.1,.97,.52,4.49,.52,concrete);
}

// The glass tower opposite the supermarket has a continuous projecting
// edge. Sweep a section along its measured plan, sharing it between storeys.
function cornerBalconies(building) {
  const [base,,,,,,,,,floor, groundFloor] = building;
  const curve = new THREE.CatmullRomCurve3([
    [127.1,-28.7], [123.6,-24.8], [124.9,-18.9], [128.2,-16.5], [143.8,-11.7],
  ].map(([s,t]) => new THREE.Vector3(s,t,0)));
  const path = curve.getSpacedPoints(24);
  const strip = (distance) => path.map((p,i) => {
    const tangent = curve.getTangentAt(i/(path.length-1));
    return new THREE.Vector2(...point(p.x-distance*tangent.y, p.y+distance*tangent.x));
  });
  const levels = [];
  for (let h=groundFloor+floor; h<75.7-1.6; h+=floor) levels.push(base+h);
  function layer(inner, outer, bottom, depth, material) {
    const shape = new THREE.Shape([...strip(inner), ...strip(outer).reverse()]);
    const geo = new THREE.ExtrudeGeometry(shape, {depth, bevelEnabled:false});
    geo.rotateX(-Math.PI/2);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial(material), levels.length);
    levels.forEach((z,i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0,z+bottom,0)));
    mesh.castShadow = bottom < 0;
    mesh.receiveShadow = true;
    return mesh;
  }
  return [
    layer(-.68,1.86,-.27,.32,{color:ivory}),
    layer(1.73,1.78,.05,.88,{color:0x486070, metalness:.28, roughness:.17, transparent:true, opacity:.68}),
    layer(1.7,1.81,.93,.065,{color:steel}),
  ];
}

// Solano south of Verdi. Dimensions inside each bay are visual estimates.
function grille(box, u, z, depth, width, height, spacing = .16) {
  const count = Math.ceil(width/spacing);
  for (let i=0; i<=count; i++) {
    box(u-width/2+i*width/count, z, depth, .027, height, .035, steel);
  }
  for (const y of [z+.08,z+height-.08]) box(u,y,depth,width,.038,.045,steel);
}

function shutterSlats(box, u, z, depth, width, height, color) {
  const count = Math.ceil(height/.09), pitch = height/count;
  box(u,z,depth,width,height,.04,shadow);
  for (let i=0; i<count; i++) box(u,z+i*pitch,depth+.035,width,pitch*.91,.04,color);
}

function hedgeHouse(box, bay, w) {
  box(w/2,-.2,.09,w,4.6,.21,0xd5cbb3);
  box(w*.77,.24,.27,w*.46,3.96,.32,0x914730,BRICK);
  box(w/2,3.78,.75,w+.1,.2,1.56,ivory);
  box(w*.78,4.12,.36,w*.45,.22,.64,ivory);
  for (const u of [.92,2.58,4.98]) {
    const width = u>4 ? 1.67 : 1.36;
    bay(u,1.19,width,1.74,.5,2);
    shutterSlats(box,u,2.52,.63,width,.4,0xbab6b0);
    grille(box,u,1.12,.71,width,1.86);
  }
  box(3.57,.35,.49,.87,2.64,.16,0x998976);
  box(3.57,1.51,.59,.12,.05,.09,steel);
}

function garageHouse(box, bay, w) {
  box(w/2,-.16,.11,w,4.91,.26,ivory);
  box(w/2,0,.28,w,3.05,.2,0x987158);
  box(w/2,3.05,.5,w,.21,1.07,ivory);
  box(w/2,4.49,.35,w,.16,.81,rust);
  bay(1.64,1.05,2.63,1.82,.47,3);
  shutterSlats(box,1.64,1.08,.61,2.58,1.75,0xb4a8a0);
  box(3.57,.39,.5,.87,2.46,.19,ivory);
  shutterSlats(box,5.3,.24,.56,2.18,2.46,0xafa99f);
  bay(5.4,3.39,1.92,.87,.39,3);
  grille(box,1.64,1.03,.72,2.65,1.87);
}

function archHouse(box, bay, w) {
  // The export contains the projecting ground-floor bays up to 1.2 m
  // ahead of the wall plane. Keep the window trim clear of those vertices.
  box(w/2,-.2,.7,w,7.37,1.48,0xcebf9e);
  for (const u of [2.19,6.45]) {
    bay(u,4.24,1.36,1.82,1.52,2);
    box(u,4.11,1.62,1.7,.15,.37,ivory);
    box(u,6.22,1.69,1.97,.15,.56,0x875641);
  }
  bay(2.19,.93,2.36,1.85,1.54,3);
  grille(box,2.19,.87,1.78,2.4,1.98);
  box(6.45,.1,1.56,1.91,2.3,.18,0x49372c);
  // Vertical chords describe the fanlight and its pale masonry surround.
  for (let i=-16; i<=16; i++) {
    const x=i*.06, h=Math.sqrt(1-x*x);
    box(6.45+x,2.37,1.58,.061,h,.16,shadow);
    box(6.45+x,2.37+h,1.61,.061,.135/h,.24,ivory);
  }
  grille(box,6.45,.18,1.75,1.91,2.17);
  box(w/2,6.9,1.49,w,.15,.36,ivory);
}
