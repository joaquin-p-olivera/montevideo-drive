import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { stepRate } from './footsteps.mjs';

// Local metres: +X faces forward, +Y is up and +Z is the runner's right.
// All the small garment pieces on each joint share one vertex-coloured draw.
const ink = 0x152232,
  ocean = 0x156069,
  teal = 0x30958f,
  trim = 0xa0e3d3;
const shell = 0xe55938,
  seam = 0xa63524,
  light = 0xff7850,
  gold = 0xffba44;
const pants = 0x293850,
  crease = 0x202e43,
  ivory = 0xfff3da;
const skin = 0xb76b46,
  blush = 0x9a4b37,
  hair = 0x2b191b,
  curl = 0x482727;
const leg = 0.455,
  ankle = 0.09,
  tau = Math.PI * 2;
const { sin, cos, min, max, abs, hypot } = Math;
const { lerp, smoothstep } = THREE.MathUtils;

function oval(x, y, z, a, b, c, n = 10) {
  return new THREE.SphereGeometry(1, n, Math.max(5, n / 2)).scale(a, b, c).translate(x, y, z);
}
function block(x, y, z, a, b, c) {
  return new THREE.BoxGeometry(a, b, c).translate(x, y, z);
}
function piping(radius, ...points) {
  const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(path, points.length * 2, radius, 5, false);
}

// Tailored sections from bottom to top: height, fore/aft and lateral radii,
// then optional centre offsets. Keep the normals continuous around the seam.
function loft(rings, n = 16) {
  const xyz = [],
    index = [];
  rings.forEach(([y, rx, rz, x = 0, z = 0], row) => {
    for (let i = 0; i < n; i++) {
      const a = (tau * i) / n;
      xyz.push(x + rx * cos(a), y, z + rz * sin(a));
      const j = row * n + i,
        k = row * n + ((i + 1) % n);
      if (row) index.push(j - n, j, k, j - n, k, k - n);
    }
  });
  const last = (rings.length - 1) * n;
  for (let i = 1; i < n - 1; i++) index.push(0, i, i + 1, last, last + i + 1, last + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function part(parent, name, x, y, z, pieces) {
  const geometries = pieces.map(([hex, g]) => {
    const c = new THREE.Color(hex);
    const values = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < values.length; i += 3) c.toArray(values, i);
    g.setAttribute('color', new THREE.BufferAttribute(values, 3));
    g.deleteAttribute('uv');
    return g;
  });
  const mesh = new THREE.Mesh(
    mergeGeometries(geometries),
    parent.material ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 })
  );
  mesh.position.set(x, y, z);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function jacket(hips) {
  const pieces = [
    [
      shell,
      loft([
        [0, 0.122, 0.162],
        [0.055, 0.137, 0.183],
        [0.11, 0.126, 0.17],
        [0.195, 0.114, 0.144],
        [0.29, 0.122, 0.163],
        [0.37, 0.139, 0.185, 0.012],
        [0.445, 0.119, 0.207],
        [0.495, 0.085, 0.18],
        [0.535, 0.067, 0.078],
      ]),
    ],
    [
      seam,
      loft([
        [0.012, 0.13, 0.17],
        [0.038, 0.134, 0.179],
        [0.044, 0.136, 0.181],
      ]),
    ],
    [
      light,
      loft([
        [0.475, 0.106, 0.124],
        [0.526, 0.103, 0.107, -0.015],
        [0.555, 0.093, 0.101, -0.016],
      ]),
    ],
    [
      ink,
      piping(
        0.006,
        [0.13, 0.025, 0],
        [0.117, 0.197, 0],
        [0.154, 0.37, 0],
        [0.111, 0.466, 0],
        [0.077, 0.55, 0]
      ),
    ],
    [gold, block(0.099, 0.506, 0, 0.012, 0.033, 0.012)],
    [skin, oval(0, 0.556, 0, 0.062, 0.09, 0.065)],
    // Curved daypack, storm flap, bottom reinforcement and front pocket.
    [
      ink,
      loft([
        [0.095, 0.033, 0.118, -0.159],
        [0.124, 0.065, 0.145, -0.17],
        [0.24, 0.064, 0.154, -0.18],
        [0.411, 0.068, 0.141, -0.16],
        [0.46, 0.038, 0.109, -0.142],
        [0.47, 0.015, 0.074, -0.129],
      ]),
    ],
    [
      ocean,
      loft([
        [0.136, 0.034, 0.131, -0.191],
        [0.2, 0.05, 0.148, -0.2],
        [0.383, 0.05, 0.141, -0.185],
        [0.43, 0.03, 0.124, -0.175],
        [0.448, 0.014, 0.109, -0.158],
      ]),
    ],
    [
      teal,
      loft([
        [0.325, 0.039, 0.142, -0.204],
        [0.39, 0.043, 0.144, -0.19],
        [0.446, 0.022, 0.12, -0.166],
      ]),
    ],
    [ink, oval(-0.232, 0.216, 0, 0.037, 0.083, 0.124, 16)],
    [ocean, oval(-0.238, 0.209, 0, 0.036, 0.071, 0.119, 16)],
    [
      trim,
      piping(
        0.004,
        [-0.257, 0.237, -0.104],
        [-0.273, 0.237, -0.052],
        [-0.277, 0.237, 0],
        [-0.273, 0.237, 0.052],
        [-0.257, 0.237, 0.104]
      ),
    ],
    [gold, block(-0.261, 0.219, 0.098, 0.01, 0.035, 0.012)],
    // Sunrise over two waves, embroidered on the flap.
    [gold, oval(-0.247, 0.374, 0, 0.011, 0.029, 0.029, 16)],
    [ink, block(-0.253, 0.353, 0, 0.011, 0.019, 0.068)],
    [
      ivory,
      piping(
        0.004,
        [-0.258, 0.358, -0.042],
        [-0.26, 0.362, -0.013],
        [-0.26, 0.354, 0.012],
        [-0.258, 0.358, 0.042]
      ),
    ],
    [
      trim,
      piping(
        0.003,
        [-0.258, 0.345, -0.04],
        [-0.26, 0.349, -0.013],
        [-0.26, 0.341, 0.012],
        [-0.258, 0.345, 0.04]
      ),
    ],
  ];
  for (const d of [-1, 1]) {
    pieces.push(
      [
        ink,
        piping(
          0.026,
          [-0.18, 0.354, 0.105 * d],
          [-0.106, 0.484, 0.112 * d],
          [0, 0.516, 0.123 * d],
          [0.102, 0.425, 0.119 * d],
          [0.107, 0.306, 0.108 * d],
          [0.06, 0.177, 0.133 * d],
          [-0.143, 0.151, 0.134 * d]
        ),
      ],
      [ocean, piping(0.011, [0.113, 0.44, 0.123 * d], [0.134, 0.365, 0.112 * d], [0.12, 0.295, 0.11 * d])],
      [ink, block(-0.231, 0.323, 0.089 * d, 0.022, 0.102, 0.028)],
      [gold, block(-0.245, 0.312, 0.089 * d, 0.012, 0.021, 0.033)],
      [ink, block(-0.252, 0.312, 0.089 * d, 0.006, 0.009, 0.018)],
      [seam, piping(0.005, [0.092, 0.108, 0.127 * d], [0.105, 0.15, 0.088 * d], [0.11, 0.194, 0.055 * d])]
    );
  }
  return part(hips, 'windbreaker', 0, 0, 0, pieces);
}

function portrait(torso) {
  const pieces = [
    [
      skin,
      loft(
        [
          [0, 0.045, 0.043, 0.053],
          [0.03, 0.074, 0.071, 0.032],
          [0.09, 0.097, 0.091, 0.018],
          [0.139, 0.104, 0.092, 0.01],
          [0.188, 0.097, 0.09, 0.008],
          [0.223, 0.062, 0.066],
        ],
        20
      ),
    ],
    [
      skin,
      loft(
        [
          [0.07, 0.011, 0.015, 0.116],
          [0.078, 0.017, 0.017, 0.116],
          [0.123, 0.007, 0.01, 0.112],
        ],
        10
      ),
    ],
    [blush, oval(0.108, 0.044, 0, 0.006, 0.007, 0.022)],
    [hair, oval(-0.039, 0.14, 0, 0.095, 0.126, 0.105, 20)],
    [hair, oval(-0.005, 0.198, 0, 0.114, 0.078, 0.106, 20)],
    [hair, oval(-0.117, 0.217, 0, 0.068, 0.06, 0.075, 14)],
    [gold, oval(-0.159, 0.213, 0, 0.028, 0.045, 0.054)],
  ];
  for (const d of [-1, 1]) {
    pieces.push(
      [skin, oval(0.001, 0.092, d * 0.093, 0.019, 0.034, 0.015)],
      [gold, new THREE.TorusGeometry(0.012, 0.003, 5, 12).translate(0.01, 0.066, d * 0.105)],
      [hair, oval(0.105, 0.109, d * 0.039, 0.006, 0.008, 0.014)],
      [ivory, oval(0.11, 0.111, d * 0.037, 0.002, 0.002, 0.002, 6)],
      [hair, piping(0.004, [0.111, 0.13, d * 0.022], [0.104, 0.137, d * 0.044], [0.087, 0.133, d * 0.063])],
      [hair, oval(0.03, 0.168, d * 0.081, 0.056, 0.057, 0.025)],
      [
        curl,
        piping(
          0.006,
          [0.082, 0.199, d * 0.078],
          [0.056, 0.157, d * 0.095],
          [0.045, 0.103, d * 0.094],
          [0.031, 0.079, d * 0.095]
        ),
      ],
      [
        curl,
        piping(
          0.008,
          [0.067, 0.239, d * 0.059],
          [0.015, 0.26, d * 0.055],
          [-0.05, 0.251, d * 0.06],
          [-0.12, 0.215, d * 0.046]
        ),
      ]
    );
  }
  const head = part(torso, 'head', 0.006, 0.548, 0, pieces);
  const tail = part(head, 'ponytail', -0.166, 0.215, 0, [
    [
      hair,
      loft([
        [-0.181, 0.014, 0.019, -0.046],
        [-0.135, 0.041, 0.047, -0.058],
        [-0.07, 0.055, 0.062, -0.052],
        [-0.018, 0.046, 0.048, -0.029],
        [0.022, 0.022, 0.027, -0.011],
      ]),
    ],
    [
      curl,
      piping(
        0.012,
        [-0.013, 0.012, 0.015],
        [-0.085, -0.045, 0.02],
        [-0.103, -0.102, 0],
        [-0.082, -0.159, -0.015]
      ),
    ],
    [
      curl,
      piping(
        0.013,
        [-0.018, 0.01, -0.013],
        [-0.056, -0.051, -0.055],
        [-0.069, -0.118, -0.04],
        [-0.042, -0.179, -0.02]
      ),
    ],
  ]);
  return { head, tail };
}

function limbs(hips, torso, d) {
  const side = d > 0 ? 'right' : 'left';
  const thigh = part(hips, side + '-thigh', 0, 0, 0.092 * d, [
    [
      pants,
      loft([
        [-0.47, 0.061, 0.061],
        [-0.399, 0.066, 0.064],
        [-0.29, 0.075, 0.074, -0.006],
        [-0.108, 0.101, 0.092],
        [-0.036, 0.102, 0.096],
        [0.037, 0.091, 0.086],
      ]),
    ],
    [crease, piping(0.006, [0, -0.049, 0.092 * d], [-0.005, -0.218, 0.081 * d], [0, -0.398, 0.063 * d])],
    [teal, piping(0.006, [0, -0.09, 0.093 * d], [-0.003, -0.15, 0.089 * d])],
  ]);
  const shin = part(thigh, side + '-calf', 0, -leg, 0, [
    [pants, oval(0, 0, 0, 0.064, 0.064, 0.062)],
    [
      pants,
      loft([
        [-0.38, 0.047, 0.046, -0.005],
        [-0.35, 0.052, 0.052, -0.005],
        [-0.325, 0.051, 0.048, -0.009],
        [-0.17, 0.07, 0.066, -0.019],
        [-0.115, 0.074, 0.068, -0.015],
        [-0.028, 0.064, 0.063],
        [0, 0.059, 0.059],
      ]),
    ],
    [
      crease,
      loft([
        [-0.398, 0.047, 0.046, -0.005],
        [-0.37, 0.049, 0.049, -0.005],
      ]),
    ],
    [
      ivory,
      loft([
        [-0.464, 0.043, 0.042],
        [-0.39, 0.044, 0.042],
      ]),
    ],
    [
      teal,
      loft([
        [-0.423, 0.044, 0.043],
        [-0.412, 0.044, 0.043],
      ]),
    ],
  ]);
  const foot = part(shin, side + '-shoe', 0, -leg, 0, [
    ...[0, 1, 2, 3, 4].map((i) => [crease, block(-0.04 + 0.047 * i, -0.09, 0, 0.025, 0.003, 0.072)]),
    [
      ink,
      loft([
        [-0.09, 0.133, 0.05, 0.052],
        [-0.08, 0.146, 0.059, 0.059],
        [-0.068, 0.148, 0.061, 0.061],
      ]),
    ],
    [
      ivory,
      loft([
        [-0.079, 0.146, 0.06, 0.061],
        [-0.057, 0.15, 0.062, 0.062],
        [-0.045, 0.142, 0.059, 0.06],
      ]),
    ],
    [
      teal,
      loft([
        [-0.05, 0.142, 0.059, 0.061],
        [-0.025, 0.138, 0.061, 0.06],
        [0.002, 0.094, 0.059, 0.021],
        [0.031, 0.072, 0.054, -0.006],
      ]),
    ],
    [ocean, oval(-0.055, -0.013, 0, 0.027, 0.042, 0.05)],
    [gold, block(-0.083, 0.012, 0, 0.009, 0.046, 0.022)],
    [
      ivory,
      piping(0.008, [0.108, -0.039, 0.059 * d], [0.044, -0.011, 0.061 * d], [-0.008, -0.037, 0.06 * d]),
    ],
    ...[0, 1, 2].map((i) => [ivory, block(0.07 + 0.021 * i, 0.013 - 0.007 * i, 0, 0.008, 0.006, 0.076)]),
  ]);
  const upper = part(torso, side + '-sleeve', 0, 0.441, 0.209 * d, [
    [shell, oval(0, 0, 0, 0.077, 0.079, 0.073)],
    [
      shell,
      loft([
        [-0.303, 0.056, 0.056],
        [-0.265, 0.062, 0.063],
        [-0.254, 0.058, 0.058],
        [-0.112, 0.071, 0.068],
        [-0.046, 0.078, 0.072],
        [0.014, 0.073, 0.068],
      ]),
    ],
    [
      ink,
      loft([
        [-0.141, 0.072, 0.07],
        [-0.098, 0.074, 0.07],
      ]),
    ],
    [
      ivory,
      loft([
        [-0.122, 0.075, 0.071],
        [-0.108, 0.075, 0.071],
      ]),
    ],
    [light, piping(0.005, [0, 0.064, 0.041 * d], [0, 0.022, 0.072 * d], [0, -0.088, 0.071 * d])],
  ]);
  const pieces = [
    [shell, oval(0, 0, 0, 0.06, 0.061, 0.056)],
    [
      shell,
      loft([
        [-0.222, 0.043, 0.041],
        [-0.202, 0.05, 0.048],
        [-0.185, 0.046, 0.047],
        [-0.096, 0.061, 0.056],
        [-0.034, 0.062, 0.058],
        [0, 0.058, 0.056],
      ]),
    ],
    [
      seam,
      loft([
        [-0.237, 0.042, 0.04],
        [-0.21, 0.045, 0.044],
      ]),
    ],
    [skin, oval(0, -0.249, 0, 0.035, 0.044, 0.03)],
    [skin, oval(0.004, -0.302, 0, 0.046, 0.06, 0.028)],
    [skin, oval(0.043, -0.302, -0.016 * d, 0.017, 0.037, 0.016)],
  ];
  for (let i = 0; i < 4; i++)
    pieces.push([
      skin,
      oval(0.034 - 0.02 * i, -0.354, -0.007 * d, 0.011, 0.041 - 0.004 * abs(i - 1), 0.014, 8),
    ]);
  if (d < 0)
    pieces.push(
      [
        ink,
        loft([
          [-0.263, 0.039, 0.035],
          [-0.24, 0.039, 0.035],
        ]),
      ],
      [ink, block(0, -0.25, -0.038, 0.041, 0.043, 0.015)],
      [teal, block(0, -0.25, -0.046, 0.032, 0.034, 0.002)]
    );
  const lower = part(upper, side + '-forearm', 0, -0.298, 0, pieces);
  return { d, thigh, shin, foot, upper, lower, x: 0, lift: 0, toe: 0, swing: 0 };
}

// A vertex-alpha gradient needs no texture fetch, canvas or extra render pass.
function contactShadow() {
  const g = new THREE.CircleGeometry(1, 24);
  const colors = new Float32Array(g.attributes.position.count * 4);
  colors[3] = 1;
  g.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(
    g,
    new THREE.MeshBasicMaterial({
      transparent: true,
      vertexColors: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  m.name = 'foot-contact';
  m.userData.noAO = true;
  return m;
}

// The supporting shoe moves backwards at ground speed; on recovery the
// heel folds up first, then the toe swings forward to the next contact.
function step(limb, cycle, duty, reach, run, move, flight, ascent) {
  const u = max(0, (cycle - duty) / (1 - duty));
  const swing = sin(Math.PI * u);
  const x = cycle < duty ? 1 - (2 * cycle) / duty : -cos(Math.PI * u);
  const toe = swing * (-0.35 - 0.78 * run + 0.56 * u);
  limb.x = lerp(reach * x, limb.d * (0.135 + 0.14 * move), flight);
  limb.lift = lerp(
    swing * swing * (0.115 + 0.31 * run) * move + max(0, -sin(toe)) * 0.16,
    0.035 + ascent * (limb.d > 0 ? 0.235 : 0.115),
    flight
  );
  limb.toe = lerp(toe * move, -0.34 * ascent, flight);
  limb.swing = lerp(cos(tau * (cycle + 0.25 - duty * 0.5)) * move, limb.d * 0.72, flight);
}

function articulate(limb, hipY, run, flight, breath) {
  const { thigh, shin, foot, upper, lower, d, swing } = limb;
  const drop = hipY - ankle - limb.lift;
  const half = Math.acos(min(1, hypot(drop, limb.x) / (2 * leg)));
  thigh.rotation.z = Math.atan2(limb.x, drop) + half;
  shin.rotation.z = -2 * half;
  foot.rotation.z = limb.toe - thigh.rotation.z - shin.rotation.z;
  upper.rotation.x = -d * (0.103 + 0.12 * flight);
  upper.rotation.z = -0.145 - 0.21 * run - swing * (0.36 + 0.49 * run) + 0.013 * breath;
  lower.rotation.z = 0.21 + run * 1.07 + 0.36 * flight - 0.1 * swing;
  lower.rotation.x = d * (0.045 + run * 0.115);
}

export function createAvatar() {
  const mesh = new THREE.Group();
  mesh.name = 'rambla-runner';
  const hips = part(mesh, 'hips', 0, 0.986, 0, [[pants, oval(-0.013, 0, 0, 0.126, 0.12, 0.185, 16)]]);
  const torso = jacket(hips);
  const { head, tail } = portrait(torso);
  const left = limbs(hips, torso, -1),
    right = limbs(hips, torso, 1);
  const shadow = contactShadow();
  mesh.add(shadow);

  let time = 0,
    phase = 0,
    stepping = false,
    move = 0,
    run = 0,
    flight = 0,
    reach = 0;
  let lastHeading,
    bank = 0,
    fall = 0,
    landing = 0,
    floor = 0;
  function update(walker, dt) {
    const { pos, heading, grounded, verticalSpeed } = walker;
    mesh.position.set(pos.x, pos.z, -pos.y);
    mesh.rotation.y = heading;
    dt = min(0.1, max(0, dt));
    time += dt;
    const speed = min(5.4, abs(walker.speed));
    const rate = grounded ? stepRate(speed) : 0;
    const follow = 1 - Math.exp(-14 * dt);
    const delta = heading - (lastHeading ?? heading);
    const turn = Math.atan2(sin(delta), cos(delta)) / max(dt, 0.001);
    lastHeading = heading;
    bank += (max(-1, min(1, turn * 0.28)) - bank) * follow;
    run += (smoothstep(speed, 1.65, 5.4) - run) * follow;
    move += (smoothstep(speed, 0, 0.95) - move) * follow;
    flight += (Number(!grounded) - flight) * (1 - Math.exp(-19 * dt));
    if (grounded) {
      floor = pos.z;
      landing = max(landing, min(1, fall / 5));
      fall = 0;
    } else {
      floor = walker.floorZ ?? floor;
      fall = max(fall, -verticalSpeed);
    }
    landing *= Math.exp(-11 * dt);
    const height = max(0, pos.z - floor);
    shadow.position.y = 0.018 - height;
    shadow.scale.set(0.44 + height * 0.14, 1, 0.34 + height * 0.14);
    shadow.material.opacity = 0.42 / (1 + height * 3);

    const duty = lerp(0.515, 0.29, run);
    const ascent = smoothstep(verticalSpeed, -5, 2);
    if (rate) phase = ((stepping ? phase : 0) + dt * rate * 0.5) % 1;
    stepping = rate > 0;
    reach += ((rate ? min(0.51, (speed * duty) / rate) : 0) - reach) * follow;
    step(left, (phase + 0.75) % 1, duty, reach, run, move, flight, ascent);
    step(right, (phase + 0.25) % 1, duty, reach, run, move, flight, ascent);

    const breath = sin(time * 2.3);
    const bob = cos((phase - 0.145 * run) * tau * 2);
    const stance = 0.986 - move * (0.044 + 0.044 * run) + (0.019 + 0.028 * run) * bob * move;
    // Bound pelvis height by the reach of BOTH legs, avoiding skating or
    // hyperextended knees when the stride changes with acceleration.
    const hipY = min(
      stance - 0.091 * landing + breath * 0.002,
      ankle + left.lift + Math.sqrt(4 * leg * leg - left.x * left.x),
      ankle + right.lift + Math.sqrt(4 * leg * leg - right.x * right.x)
    );
    hips.position.set(0, hipY, 0.022 * sin(tau * phase) * move);
    torso.rotation.set(
      bank * (0.06 + 0.17 * run),
      0.105 * right.swing,
      -0.035 * move - 0.148 * run - 0.1 * landing + 0.009 * breath
    );
    head.rotation.set(
      -torso.rotation.x * 0.6,
      bank * 0.3 - torso.rotation.y * 0.72 + 0.045 * sin(time * 1.43) * (1 - move),
      -torso.rotation.z * 0.76 + move * 0.024 * bob
    );
    tail.rotation.z = -0.07 - 0.28 * run + 0.22 * move * sin(phase * tau * 2 - 0.45) - flight * 0.31;
    tail.rotation.x = bank * 0.31 + 0.125 * right.swing;
    articulate(left, hipY, run, flight, breath);
    articulate(right, hipY, run, flight, breath);
  }
  return { mesh, update };
}
