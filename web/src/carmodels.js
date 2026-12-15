// Procedural car bodies modelled on the usual Montevideo fleet (small hatchbacks and sedans, compact SUVs,
// pickups, small vans): a lofted, rounded body with tumblehome, glazing, pillars, bumpers, lights, plates,
// mirrors and wheels with rims. Paint is tinted per instance independently of glass, lamps and trim.
// Cars face +X, sit on y = 0, z is the lateral axis.
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// L length, W width, H height, wb wheelbase, r wheel radius, sill (body bottom), belt (window line),
// cab [rear, front] of the roof in units of L/2,
// shield/back: windshield and rear window run (m), bed: open cargo bed (pickups), box: van body
export const CAR_TYPES = {
  hatch: {
    L: 3.95,
    W: 1.7,
    H: 1.47,
    wb: 2.5,
    r: 0.3,
    sill: 0.3,
    belt: 0.92,
    cab: [-0.88, 0.12],
    shield: 0.85,
    back: 0.28,
  },
  wagon: {
    L: 4.56, W: 1.78, H: 1.51, wb: 2.65, r: .313,
    sill: .32, belt: .945, cab: [-.875,.135], shield: .86, back: .23,
  },
  sedan: {
    L: 4.45,
    W: 1.74,
    H: 1.47,
    wb: 2.6,
    r: 0.31,
    sill: 0.3,
    belt: 0.93,
    cab: [-0.55, 0.15],
    shield: 0.85,
    back: 0.55,
  },
  suv: {
    L: 4.3,
    W: 1.79,
    H: 1.63,
    wb: 2.62,
    r: 0.34,
    sill: 0.42,
    belt: 1.05,
    cab: [-0.84, 0.15],
    shield: 0.75,
    back: 0.3,
  },
  pickup: {
    L: 5.3,
    W: 1.85,
    H: 1.8,
    wb: 3.08,
    r: 0.37,
    sill: 0.48,
    belt: 1.15,
    cab: [-0.25, 0.22],
    shield: 0.7,
    back: 0.05,
    bed: true,
  },
  van: {
    L: 4.4,
    W: 1.76,
    H: 1.85,
    wb: 2.7,
    r: 0.31,
    sill: 0.34,
    belt: 1.05,
    cab: [-0.98, 0.42],
    shield: 0.55,
    back: 0.02,
    box: true,
  },
};

const BLACK = [0.012, 0.014, 0.017],
  TRIM = [0.033, 0.038, 0.044],
  SILVER = [0.52, 0.54, 0.55],
  WHITE = [1, 1, 1];

function part(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const data = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < data.length; i += 3) data.set(color, i);
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return g;
}

function box(w, h, d, x, y, z, color = BLACK) {
  return part(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}

// Join two profiles sampled in the same order. Flip the winding on the
// opposite flank, keeping smooth normals inside each stamped panel.
function strip(first, second, flip, color = WHITE) {
  const g = new THREE.BufferGeometry(),
    idx = [];
  g.setAttribute('position', new THREE.Float32BufferAttribute([...first, ...second].flat(), 3));
  for (let i = 0, n = first.length; i < n - 1; i++) idx.push(i, i + 1, i + n, i + n, i + 1, i + n + 1);
  g.setIndex(flip ? idx.reverse() : idx);
  g.computeVertexNormals();
  return part(g, color);
}

function wheel(body, x, z, r, side, near) {
  const disc = (radius, width, offset, color, segments = near ? 28 : 12) => {
    const g = new THREE.CylinderGeometry(radius, radius, width, segments).rotateX(Math.PI / 2);
    body.push(part(g.translate(x, r, z + side * offset), color));
  };
  disc(r, 0.213, 0, BLACK);
  disc(r * 0.65, 0.014, 0.108, near ? TRIM : SILVER);
  if (!near) return;
  // Recess the rotor behind the spokes. Keep rim, bolts and sidewall in
  // the existing body batch so the far model has no extra submissions.
  disc(r*.51,.006,.116,[.18,.175,.16],20);
  disc(r*.32,.008,.118,TRIM,16);
  const face = z + side * 0.119;
  for (let i=0;i<5;i++){
    const a=i*2*Math.PI/5;
    const lug=new THREE.CylinderGeometry(.009,.009,.008,6).rotateX(Math.PI/2);
    body.push(part(lug.translate(x+r*.14*Math.cos(a),r+r*.14*Math.sin(a),z+side*.138),SILVER));
  }
  for (const [radius, tube, color] of [
    [0.86, 0.09, BLACK],
    [0.64, 0.037, SILVER],
    [0.746, 0.011, [.026,.025,.024]],
  ]) {
    body.push(part(new THREE.TorusGeometry(r * radius, r * tube, 4, 24).translate(x, r, face), color));
  }
  for (let i = 0; i < 7; i++) {
    const a = (i * 2 * Math.PI) / 7;
    const spoke = new THREE.BoxGeometry(r * 0.113, r * 0.52, 0.025).translate(0.007, r * 0.36, 0);
    body.push(part(spoke.rotateZ(a).translate(x, r, face), SILVER));
  }
  disc(r * 0.18, 0.029, 0.12, SILVER, 12);
  disc(r * 0.095, 0.009, 0.137, TRIM, 10);
}

// Round the shoulder and wrap the lamps around the body. A common
// deformation keeps seams aligned. Apply the inverse transpose to normals
// so gloss follows the new curvature without smoothing hard trim edges.
function roundCorners(g, t) {
  const { position: p, normal: n } = g.attributes;
  const l = t.L / 2,
    w = t.W / 2;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const a = Math.max(0, (Math.abs(x) - l + 0.48) / 0.48);
    const b = z / w;
    const roof = Math.max(0, (y - t.belt) / (t.H - t.belt));
    // Only deform the end panels and cabin, leaving wheels and axle limits intact.
    if (y < t.r * 2.1 && Math.abs(x) < t.wb / 2 + t.r + 0.06) continue;
    const inset = 0.084 * a * a * b ** 4;
    const drop = (0.028 * a * a + 0.072 * roof ** 2) * b ** 4;
    p.setXYZ(i, x - Math.sign(x) * inset, y - drop, z);
    const nx = n.getX(i),
      ny = n.getY(i);
    const dy = ny / (1 - (0.144 * roof * b ** 4) / (t.H - t.belt));
    const dx = (nx + (dy * Math.sign(x) * 0.056 * a * b ** 4) / 0.48) / (1 - (0.168 * a * b ** 4) / 0.48);
    const dz =
      n.getZ(i) +
      ((4 * b ** 3) / w) * (Math.sign(x) * dx * 0.084 * a * a + dy * (0.028 * a * a + 0.072 * roof ** 2));
    const length = Math.hypot(dx, dy, dz) || 1;
    n.setXYZ(i, dx / length, dy / length, dz / length);
  }
}

// Local +X is forward. Separate glass panels keep their tint when the
// instanced paint color changes. The far version keeps the same silhouette.
export function buildCarModel(type, near = true) {
  const t = CAR_TYPES[type],
    l = t.L / 2,
    w = t.W / 2;
  const paint = [],
    body = [],
    glass = [],
    front = [],
    rear = [],
    plate = [];
  const axles = [-t.wb / 2, t.wb / 2];
  const belt = t.belt,
    low = t.sill * 0.68;
  const width = (x) => w * (1 - 0.105 * Math.pow(Math.abs(x / l), 10));
  const shoulder = (x) => belt - (x > 0 ? 0.165 : 0.065) * Math.pow(Math.abs(x / l), 4);
  const roofRear = t.cab[0] * l,
    roofFront = t.cab[1] * l;
  const back = Math.max(-l + 0.04, roofRear - t.back),
    windshield = roofFront + t.shield;
  const pillar = t.box ? roofFront - 0.72 : (roofRear + roofFront) * 0.5;
  const cabin = [back, back + 0.16, pillar - 0.055, pillar + 0.055, windshield - 0.12, windshield];
  const stations = [...cabin, -l, -l + 0.09, -l + 0.25, 0, l - 0.25, l - 0.09, l];
  for (const x of axles) {
    stations.push(x - t.r - 0.065, x + t.r + 0.065);
    const count = near ? 14 : 6;
    for (let i = 0; i <= count; i++) stations.push(x + (t.r + 0.049) * Math.cos((Math.PI * i) / count));
  }
  stations.sort((a, b) => a - b);
  const fender = (x) => {
    const dx = Math.abs(Math.abs(x) - t.wb / 2);
    return dx <= t.r + 0.0491 ? t.r + Math.sqrt(Math.max(0, (t.r + 0.049) ** 2 - dx ** 2)) : low;
  };

  const roofWidth = w * (t.box ? 0.94 : 0.82);
  for (const s of [-1, 1]) {
    const line = (y, z) => stations.map((x) => [x, y(x), s * z(x)]);
    const profile=[[0,0],[.16,.013],[.31,.006],[.74,.012],[.92,.008],[1,0]];
    const bottom = line(fender, (x) => width(x) - 0.028);
    const crease = line((x) => shoulder(x) - 0.052, width);
    const edge = line(shoulder, (x) => width(x) - 0.046);
    if (near) {
      // A rolled shoulder above a recessed sill. Share normals across
      // strips for a continuous specular highlight along each door.
      const positions=[], indices=[];
      const cols=stations.length;
      profile.forEach(([f,offset],row)=>{
        for(let j=0;j<cols;j++) {
          const a=bottom[j], b=crease[j];
          const taper=Math.min(1,Math.max(0,(b[1]-a[1])/.26));
          const crown=offset*taper*Math.min(1,(l-Math.abs(a[0]))/.24);
          positions.push(a[0],a[1]+f*(b[1]-a[1]),a[2]+f*(b[2]-a[2])+s*crown);
          const k=row*cols+j;
          if(row && j) indices.push(k-cols-1,k-cols,k,k-cols-1,k,k-1);
        }
      });
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
      g.setIndex(s<0?indices.reverse():indices);
      g.computeVertexNormals();
      paint.push(part(g,WHITE));
    } else paint.push(strip(bottom,crease,s<0));
    paint.push(strip(crease,edge,s<0));
    body.push(
      strip(
        bottom,
        line(fender, (x) => width(x) - 0.23),
        s > 0,
        BLACK,
      ),
    );
    for (const x of axles) {
      wheel(body, x, s * (width(x) - 0.132), t.r, s, near);
      body.push(box(t.r * 2 + 0.14, t.r * 1.5, 0.04, x, t.r * 1.36, s * (width(x) - 0.252), BLACK));
      if (near) {
        const arc = stations.filter((u) => Math.abs(x - u) < t.r + 0.05);
        const lip = (height) => arc.map((u) => [u, fender(u) + height, s * (width(u) - 0.022)]);
        body.push(strip(lip(0), lip(0.031), s < 0, TRIM));
      }
    }
    body.push(box(t.wb - 2 * t.r - 0.07, 0.086, 0.062, 0, low, s * (w - 0.052), TRIM));
    // Split windscreen, side glass and roof at the actual window belt.

    const rearTop = [roofRear, t.H - 0.05, s * roofWidth],
      frontTop = [roofFront, t.H - 0.05, s * roofWidth];

    const sidePoint = (x, top) => [x, top ? t.H - 0.05 : shoulder(x), s * (top ? roofWidth : width(x) - 0.046)];
    const lower = cabin.map((x) => sidePoint(x, false));
    const upper = [
      rearTop,
      sidePoint(roofRear + 0.19, true),
      sidePoint(pillar - 0.055, true),
      sidePoint(pillar + 0.055, true),
      sidePoint(roofFront - 0.115, true),
      frontTop,
    ];
    [paint, t.box ? paint : glass, body, glass, paint].forEach((target, i) => {
      const xs = stations.filter((x) => x >= cabin[i] && x <= cabin[i + 1]);
      const base = xs.map((x) => sidePoint(x, false));
      const rim = xs.map((x) => {
        const f = (x - cabin[i]) / (cabin[i + 1] - cabin[i]);
        return upper[i].map((v, j) => v + (upper[i + 1][j] - v) * f);
      });
      const blend = (f) => base.map((p, j) => p.map((v, k) => v + (rim[j][k] - v) * f));
      if (target === glass) {
        const sill = blend(0.064),
          lintel = blend(0.89);
        body.push(strip(base, sill, s < 0, BLACK), strip(lintel, blend(0.93), s < 0, BLACK));
        paint.push(strip(blend(0.93), rim, s < 0));
        glass.push(strip(sill, lintel, s < 0));
      } else target.push(strip(base, rim, s < 0, target === body ? BLACK : WHITE));
    });
    if (near && t.box) {
      body.push(box(1.92, 0.052, 0.043, -0.91, belt - 0.08, s * (w - 0.013), TRIM));
      body.push(box(0.02, 0.6, 0.02, -1.75, belt + 0.31, s * (w - 0.061), TRIM));
    }
    if (near && (type === 'suv' || type === 'wagon' || t.box)) {
      body.push(
        box(
          roofFront - roofRear - 0.18,
          0.038,
          0.043,
          (roofRear + roofFront) * 0.5,
          t.H + 0.026,
          s * (roofWidth - 0.12),
          TRIM,
        ),
      );
      for (const x of [roofRear + 0.2, roofFront - 0.2])
        body.push(box(0.16, 0.08, 0.045, x, t.H - 0.025, s * (roofWidth - 0.12), TRIM));
    }
    const mirrorX = windshield - 0.24;
    body.push(box(0.14, 0.055, 0.17, mirrorX, belt + 0.045, s * w, TRIM));
    const housing=near ? new RoundedBoxGeometry(.146,.115,.21,1,.042) : new THREE.BoxGeometry(.146,.115,.21);
    paint.push(part(housing.translate(mirrorX,belt+.09,s*(w+.098)),WHITE));
    if (near) {
      body.push(box(.012,.089,.177,mirrorX-.073,belt+.09,s*(w+.098),TRIM));
      glass.push(box(.008,.071,.155,mirrorX-.082,belt+.09,s*(w+.098),WHITE));
      body.push(box(.056,.012,.125,mirrorX+.055,belt+.076,s*(w+.115),SILVER));
      body.push(box(t.wb - 0.3, 0.026, 0.032, 0, belt - 0.028, s * (w - 0.012), TRIM));
      for (const x of [pillar, back + 0.12, ...(t.box ? [] : [windshield - 0.08])]) {
        // Follow the same stamped profile as the door skin. A straight
        // seam between its endpoints would disappear inside the panel.
        const seam=u=>profile.map(([f,offset])=>{
          const bottom=fender(u), top=shoulder(u)-.052;
          const taper=Math.min(1,Math.max(0,(top-bottom)/.26))*Math.min(1,(l-Math.abs(u))/.24);
          return [u,bottom+f*(top-bottom),s*(width(u)-.028*(1-f)+offset*taper+.003)];
        });
        body.push(strip(seam(x),seam(x+.012),s>0,TRIM));
      }
      for (const x of [pillar + 0.19, ...(t.box ? [] : [back + 0.34])])
        body.push(box(0.156, 0.032, 0.033, x, shoulder(x) - 0.125, s * width(x), SILVER));
    }
  }
  // Crown the roof, bonnet and deck across their width.
  const section = (x, y, rise, half) => [-1, -0.83, 0, 0.83, 1].map((q) => [x, y + rise * (1 - q * q), q * half]);
  const deck = (x) => section(x, shoulder(x), 0.025, width(x) - 0.046);
  const top = (x) => section(x, t.H - 0.05, 0.05, roofWidth);
  const join = (target, a, b) => target.push(strip(a, b, false, target === body ? BLACK : WHITE));
  const panel = (a, b) => {
    const xs = stations.filter((x) => x >= a && x <= b);
    // Share normals across profile stations so clearcoat highlights flow
    // along the hood, while preserving the seams at the windscreen.
    const g = new THREE.BufferGeometry(),
      triangles = [];
    g.setAttribute('position', new THREE.Float32BufferAttribute(xs.map(deck).flat(2), 3));
    for (let i = 1; i < xs.length; i++)
      for (let j = 0; j < 4; j++) {
        const v = (i - 1) * 5 + j;
        triangles.push(v, v + 1, v + 5, v + 5, v + 1, v + 6);
      }
    g.setIndex(triangles);
    g.computeVertexNormals();
    paint.push(part(g, WHITE));
  };
  if (t.bed) {
    // Keep a recessed cargo floor behind the cab, with a continuous lip
    // following the pickup's curved side panels.
    const xs = stations.filter((x) => x <= back);
    const floor = belt - 0.335;
    for (const side of [-1, 1]) {
      const edge = xs.map((x) => [x, shoulder(x), side * (width(x) - 0.046)]);
      const opening = xs.map((x) => [x, shoulder(x), side * w * 0.765]);
      const inside = xs.map((x) => [x, floor, side * w * 0.765]);
      paint.push(strip(edge, opening, side < 0));
      body.push(strip(opening, inside, side < 0, TRIM));
    }
    const length = back + l;
    body.push(box(length, 0.038, t.W * 0.765, (back - l) / 2, floor, 0, TRIM));
    for (const x of [-l + 0.04, back - 0.04]) {
      const h = shoulder(x) - floor;
      body.push(box(0.085, h, t.W * 0.77, x, floor + h / 2, 0, TRIM));
      paint.push(box(0.09, 0.03, t.W * 0.77, x, shoulder(x) + 0.009, 0, WHITE));
    }
    if (near)
      for (let i = -4; i <= 4; i++)
        body.push(box(length - 0.17, 0.02, 0.064, (back - l) / 2, floor + 0.021, i * 0.14, BLACK));
  } else panel(-l, back);
  const rearAt = (f) => deck(back).map((p, j) => p.map((v, k) => v + (top(roofRear)[j][k] - v) * f));
  join(paint, rearAt(0), rearAt(0.1));
  join(body, rearAt(0.1), rearAt(0.154));
  join(t.box ? paint : glass, rearAt(0.154), rearAt(0.884));
  join(body, rearAt(0.884), rearAt(0.91));
  join(paint, rearAt(0.91), rearAt(1));
  if (near && (type === 'suv' || type === 'wagon' || type === 'hatch')) {
    paint.push(box(0.17, 0.052, roofWidth * 2, roofRear - 0.052, t.H - 0.046, 0, WHITE));
    rear.push(box(0.026, 0.027, 0.49, roofRear - 0.14, t.H - 0.058, 0, [0.55, 0.009, 0.009]));
  }
  join(paint, top(roofRear), top(roofFront));
  if (near && type === 'sedan') {
    rear.push(box(0.025, 0.028, 0.38, back - 0.032, shoulder(back) + 0.05, 0, [0.52, 0.009, 0.009]));
    body.push(box(0.035, 0.055, 0.415, back - 0.009, shoulder(back) + 0.045, 0, BLACK));
  }
  const wind = (f) => top(roofFront).map((p, j) => p.map((v, k) => v + (deck(windshield)[j][k] - v) * f));
  join(paint, wind(0), wind(0.055));
  join(body, wind(0.055), wind(0.081));
  join(glass, wind(0.081), wind(0.92));
  join(body, wind(0.92), wind(1));
  if (near) {
    // Blades rest on the curved lower windscreen.
    for(const side of [-1,1]){
      const end=wind(.83)[2+side], mid=wind(.89)[2];
      const a=new THREE.Vector3(...mid).lerp(new THREE.Vector3(...end),.09);
      const b=new THREE.Vector3(...end);
      const axis=b.clone().sub(a);
      const blade=new THREE.BoxGeometry(.018,.014,axis.length());
      blade.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),axis.normalize()));
      const center=a.lerp(b,.5);
      body.push(part(blade.translate(center.x+.009,center.y+.012,center.z),BLACK));
    }
  }
  panel(windshield, l);
  for (const s of [-1, 1]) {
    const x = s * l,
      h = shoulder(x);
    paint.push(strip(section(x, low, 0, width(x) - 0.028), deck(x), s > 0));
    body.push(box(0.084, 0.099, t.W * 0.84, x, low + 0.03, 0, TRIM));
    paint.push(box(0.083, 0.052, t.W * 0.855, x, low + 0.097, 0, WHITE));
    if (near) body.push(box(0.021, 0.035, t.W * 0.7, x + s * 0.05, low + 0.026, 0, BLACK));
    body.push(box(0.04, 0.166, 0.55, x + s * 0.025, low + 0.194, 0, BLACK));
    plate.push(
      new THREE.PlaneGeometry(0.514, 0.122).rotateY((s * Math.PI) / 2).translate(x + s * 0.048, low + 0.194, 0),
    );
    for (const side of [-1, 1]) {
      const z = side * (width(x) - 0.213);
      body.push(box(0.056, 0.183, 0.39, x, h - 0.115, z, TRIM));
      (s > 0 ? front : rear).push(
        box(0.042, 0.112, 0.334, x + s * 0.022, h - 0.107, z, s > 0 ? [0.84, 0.89, 0.96] : [0.68, 0.014, 0.018]),
      );
      if (near) {
        // Taper the optic into the fender, with a separate indicator.
        const lens=s>0?front:rear;
        const tip=x-s*.19;
        lens.push(strip([[x,h-.14,side*width(x)],[tip,h-.087,side*width(tip)]],
          [[x,h-.048,side*width(x)],[tip,h-.053,side*width(tip)]],
          side===s,s>0?[.84,.87,.93]:[.52,.013,.012]));
        body.push(box(.022,.076,.036,x+s*.046,h-.092,z+side*.142,[.92,.29,.042]));
        body.push(box(0.022, 0.028, 0.309, x + s * 0.044, h - 0.125, z, s > 0 ? SILVER : [0.98, 0.25, 0.075]));
        body.push(box(0.028, 0.09, 0.195, x + s * 0.028, low + 0.183, z, BLACK));
        body.push(box(0.022, 0.026, 0.139, x + s * 0.045, low + 0.177, z, s > 0 ? SILVER : [0.43, 0.01, 0.01]));
        if (s > 0) {
          const bulb = new THREE.CylinderGeometry(0.042, 0.042, 0.014, 12).rotateZ(Math.PI / 2);
          body.push(part(bulb.translate(l + 0.047, h - 0.093, z), SILVER));
        }
      }
    }
  }
  body.push(box(0.069, 0.175, 0.745, l + 0.008, shoulder(l) - 0.13, 0, BLACK));
  if (near)
    for (let i = 0; i < 4; i++)
      body.push(box(0.01, 0.013, 0.711, l + 0.048, shoulder(l) - 0.191 + i * 0.043, 0, i === 3 ? SILVER : TRIM));
  const tailY = shoulder(-l);
  body.push(box(0.035, 0.02, 0.34, -l - 0.02, tailY - 0.12, 0, SILVER));
  if (near) {
    body.push(box(0.022, 0.017, t.W * 0.79, -l - 0.014, tailY - 0.267, 0, TRIM));
    body.push(box(0.03, 0.09, 0.09, -l - 0.03, tailY - 0.107, 0, SILVER));
    body.push(box(0.026, 0.048, 0.048, -l - 0.049, tailY - 0.107, 0, TRIM));
    for (const side of [-1, 1]) {
      rear.push(
        box(0.19, 0.08, 0.033, -l + 0.105, tailY - 0.093, side * (width(-l + 0.105) - 0.004), [0.54, 0.008, 0.009]),
      );
    }
  }
  const result = {};
  for (const [name, parts] of Object.entries({ paint, glass, body, front, rear, plate }))
    result[name] = mergeGeometries(parts);
  for (const geometry of Object.values(result)) roundCorners(geometry, t);
  if (near) {
    result.contact = new THREE.PlaneGeometry(t.L * 1.12, t.W * 1.28).rotateX(-Math.PI / 2).translate(0, 0.018, 0);
    // Distances from the centre to each tyre patch, in local metres.
    const contact = result.contact;
    const xy = contact.attributes.position;
    const patch = new Float32Array(xy.count*2);
    for (let i=0;i<xy.count;i++) {
      patch[2*i] = t.wb/2;
      patch[2*i+1] = width(t.wb/2)-.132;
    }
    contact.setAttribute('tyreCenter',new THREE.BufferAttribute(patch,2));
  }
  // Keep placement metadata out of the enumerable geometry groups.
  Object.defineProperty(result,'axles',{value:[t.wb/2,width(t.wb/2)-.132]});
  return result;
}
