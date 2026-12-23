// Observed roadside hardware, independent of default speed limits.
// All positions in the local east/north frame. Travel is the direction
// of approaching drivers, not the normal of the plate.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toModel } from './model-space.js';

// Verdi approaching Solano from the west. Mapillary 125459289567060,
// 800777767538814 and 3756388364488034. Locations fitted to the IM curbs.
const verdi = { x: -44.47, y: 110.27, travel: 0.586 };
// Mapillary image IDs, not detection IDs. Two clusters near Asamblea
// show a single northbound 60 on the grass median. The other 60 is
// further north and faces the opposite carriageway.
export const signPosts = [
  // Landward sidewalk of Rambla República de Chile towards Solano.
  // Fitted to IM sidewalk and palm intervals. These are visual signs,
  // not inferred turn restrictions for the route graph.
  { x: 125.5, y: -11.82, travel: -2.6, panels: ['noRight'] }, // 1005150861939990, 1006393905122037
  { x: 175.31, y: 18.01, travel: -2.6, panels: ['noParking'] }, // 2080048352915039
  { x: 211.21, y: 39.75, travel: -2.6, panels: ['noParking'] }, // 27255078677463568, 836005899296059
  { x: -329.21, y: 45.26, travel: 0.56, panels: [45], lamp: true }, // 863294929458922
  { x: 305.83, y: 436.23, travel: -2.66, panels: [45] }, // 9741638895954074
  { x: 373, y: 62, travel: 0.02, panels: [60] }, // 1169454425513553
  { x: -464.6, y: 131.5, travel: 2.27, panels: [60], median: true }, // 2048658099308387
  { x: -530.28, y: 203.79, travel: -0.87, panels: [60], median: true, lamp: true }, // 4215017651871279
  { x: -42.51, y: 107.31, travel: verdi.travel, panels: ['bumpLeft', 'yield'] },
  { x: -46.43, y: 113.23, travel: verdi.travel, panels: ['bumpRight'] },
];

// Match by location, independent of export order. The inferred post
// often sits on the opposite curb. Preserve the approach heading.
const reviewedStops = [
  // [candidate X, Y, observed curb X, Y]. No replacement for an empty corner.
  [-418.31, 103.8, -418.31, 103.8], // Asamblea, left side, 1574747293826284
  [-236.91, 367.51, -231.29, 361.82], // Ramos, 940422758168239
  [-213.16, 376.91, -219.13, 382.96], // Ramos, 1112173214904022
  [103.82, 235.51, 98.38, 228.34], // Arrascaeta / Verdi, 1811779449156316
  [262.84, 303.29, 256.17, 299.86], // Velazco / Verdi, 480646213053048
  [215.85, 394.84, 208.31, 390.91], // Velazco / Rivera, 1210170232735201
  [308.44, 81.58], // 9 de Junio / Rambla, 772635970713340
];

export function resolveSigns(furniture) {
  const posts = [...signPosts];
  const stops = furniture.stops.filter(({ x, y, heading }) => {
    const match = reviewedStops.find(([u, v]) => Math.hypot(x - u, y - v) < 2);
    if (!match) return true;
    if (match.length === 4) posts.push({ x: match[2], y: match[3], travel: heading, panels: ['yield'] });
    return false;
  });
  return { posts, furniture: { ...furniture, stops } };
}

export function clearVerdiApproach([x, y]) {
  // A stationary export car straddles the speed hump.
  return Math.hypot(x - verdi.x, y - verdi.y) > 3;
}

const circular = (kind) => typeof kind === 'number' || kind === 'noParking' || kind === 'noRight';

function paint(ctx, kind) {
  function polygon(points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, 256, 256);
  if (circular(kind)) {
    for (const [radius, color] of [
      [126, '#c12221'],
      [102, 'white'],
    ]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(128, 128, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#141619';
    ctx.textAlign = 'center';
    if (kind === 'noParking' || kind === 'noRight') {
      if (kind === 'noParking') {
        ctx.font = 'bold 171px sans-serif';
        ctx.fillText('E', 128, 188);
      } else {
        polygon(
          [
            [72, 197],
            [72, 92],
            [144, 92],
            [144, 61],
            [206, 105],
            [144, 149],
            [144, 118],
            [98, 118],
            [98, 197],
          ],
          '#141619'
        );
      }
      polygon(
        [
          [37, 54],
          [54, 37],
          [219, 202],
          [202, 219],
        ],
        '#c12221'
      );
      return;
    }
    ctx.font = 'bold 117px sans-serif';
    ctx.fillText(String(kind), 128, 154, 165);
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('Km/h', 128, 196);
  } else if (kind === 'yield') {
    polygon(
      [
        [4, 4],
        [252, 4],
        [128, 252],
      ],
      '#ba2820'
    );
    polygon(
      [
        [36, 25],
        [220, 25],
        [128, 207],
      ],
      'white'
    );
    ctx.textAlign = 'center';
    ctx.font = 'bold 27px sans-serif';
    ctx.fillStyle = '#17191d';
    ctx.fillText('CEDA EL', 128, 67, 124);
    ctx.fillText('PASO', 128, 98, 92);
  } else {
    polygon(
      [
        [128, 2],
        [254, 128],
        [128, 254],
        [2, 128],
      ],
      '#222'
    );
    polygon(
      [
        [128, 8],
        [248, 128],
        [128, 248],
        [8, 128],
      ],
      '#ffba07'
    );
    ctx.fillStyle = '#17191d';
    ctx.beginPath();
    ctx.moveTo(34, 135);
    ctx.lineTo(34, 119);
    ctx.bezierCurveTo(91, 120, 74, 87, 128, 87);
    ctx.bezierCurveTo(182, 87, 165, 120, 222, 119);
    ctx.lineTo(222, 135);
    ctx.fill();
    ctx.save();
    if (kind === 'bumpRight') {
      ctx.translate(256, 0);
      ctx.scale(-1, 1);
    }
    polygon(
      [
        [169, 145],
        [180, 156],
        [142, 194],
        [157, 194],
        [157, 207],
        [119, 207],
        [119, 169],
        [132, 169],
        [132, 182],
      ],
      '#17191d'
    );
    ctx.restore();
  }
}

export function buildRoadSigns(ground, posts) {
  const poles = [],
    faces = [],
    bumps = [];
  const kinds = [...new Set(posts.flatMap((post) => post.panels))];
  const canvas = document.createElement('canvas');
  canvas.width = 256 * kinds.length;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  for (const kind of kinds) {
    paint(ctx, kind);
    ctx.translate(256, 0);
  }
  for (const { x, y, travel, panels, lamp } of posts) {
    const base = toModel(x, y, ground.heightAt(x, y));
    const height = 2.12 + 0.77 * (panels.length - 1);
    if (!lamp)
      poles.push(
        new THREE.CylinderGeometry(0.029, 0.034, height, 10)
          .translate(0, height / 2, 0)
          .translate(...base.toArray())
      );
    panels.forEach((kind, i) => {
      const yieldSign = kind === 'yield';
      const round = circular(kind);
      const points = round
        ? Array.from({ length: 32 }, (_, j) => [
            0.5 + 0.5 * Math.cos((j * Math.PI) / 16),
            0.5 + 0.5 * Math.sin((j * Math.PI) / 16),
          ])
        : yieldSign
          ? [
              [0, 1],
              [0.5, 0],
              [1, 1],
            ]
          : [
              [0, 0.5],
              [0.5, 0],
              [1, 0.5],
              [0.5, 1],
            ];
      const geo = new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))));
      const uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (kinds.indexOf(kind) + uv.getX(k)) / kinds.length);
      const size = round ? 0.67 : 0.78;
      geo
        .translate(-0.5, -0.5, 0)
        .scale(yieldSign ? 0.84 : size, yieldSign ? 0.73 : size, 1)
        .translate(0, 2.12 + i * 0.77, lamp ? 0.12 : 0.046)
        .rotateY(travel - Math.PI / 2)
        .translate(...base.toArray());
      faces.push(geo);
    });
  }
  // Visual only. Fit to the offset of the road triangles above the DTM
  // at Verdi (8 cm at the left curb, 3 cm at the right).
  for (let i = -7; i <= 7; i++) {
    const x = verdi.x + i * 0.39 * Math.sin(verdi.travel),
      y = verdi.y - i * 0.39 * Math.cos(verdi.travel);
    const seg = new THREE.CylinderGeometry(0.16, 0.16, 0.38, 10, 1, false, 0, Math.PI)
      .rotateZ(Math.PI / 2)
      .scale(1, 0.39, 1)
      .rotateY(verdi.travel - Math.PI / 2)
      .translate(...toModel(x, y, ground.heightAt(x, y) + Math.min(0.074, 0.058 - 0.006 * i)).toArray());
    const color = new THREE.Color(i % 2 ? 0x282729 : 0xd89c29);
    const colors = new Float32Array(seg.attributes.position.count * 3);
    for (let k = 0; k < colors.length; k += 3) color.toArray(colors, k);
    seg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    bumps.push(seg);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const faceMaterial = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide });
  faceMaterial.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      #include <map_fragment>
      if (!gl_FrontFacing) diffuseColor=vec4(.31,.33,.34,1.);
    `
    );
  };
  return [
    [poles, { color: 0x95999a }],
    [faces, faceMaterial],
    [bumps, { vertexColors: true }],
  ].map(([parts, mat], i) => {
    const mesh = new THREE.Mesh(
      mergeGeometries(parts),
      mat.isMaterial ? mat : new THREE.MeshStandardMaterial(mat)
    );
    mesh.name = ['sign-posts', 'road-signs', 'verdi-bump'][i];
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  });
}
