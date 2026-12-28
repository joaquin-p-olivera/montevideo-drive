import { roadPoint } from './district.js';

export const sun = [-0.7, 0.67, -0.12];
export const probe = './textures/quarry_01_1k.hdr';
const diffuse = (key) => './textures/' + key + '_diff_1k.jpg';
const normal = (key) => './textures/' + key + '_nor_1k.jpg';
const finishes = {
  'distant-city': [0.9, 0, [0.87, 0.92, 1]],
  'distant-land': [0.96, 0, [0.16, 0.17, 0.14]],
  'open-water': [0.32, 0.055, [0.025, 0.093, 0.113]],
  verge: [1, 0, [1, 1, 1], 'leafy_grass'],
  ground: [0.93, 0, [0.78, 0.8, 0.82], 'concrete_tiles'],
  wall: [0.85, 0, [1.8, 1.9, 2.1], 'concrete_pavement'],
  roof: [0.92, 0, [0.32, 0.33, 0.34]],
  curb: [0.76, 0, [0.9, 0.85, 0.82], 'concrete_pavement'],
  'retail-paving': [0.89, 0, [0.72, 0.76, 0.79], 'concrete_pavement'],
  sidewalk: [0.66, 0, [1.32, 1.26, 1.2], 'concrete_tiles'],
  mark: [0.58, 0.02, [0.83, 0.83, 0.8]],
  road: [0.2, 0.33, [0.92, 0.96, 1], 'asphalt_02'],
  road_concrete: [0.16, 0.36, [0.38, 0.42, 0.49], 'gravel_concrete'],
  tower: [0.48, 0.07, [1.23, 1.18, 1.1]],
  plinth: [0.88, 0, [1, 1, 1], 'concrete_pavement'],
  lime: [0.85, 0, [1, 1, 1], 'clay_plaster'],
  flashing: [0.32, 0.62],
  trim: [0.5, 0.32],
  display: [0.17, 0.25, [1.5, 1.5, 1.5]],
  window: [0.14, 0.35, [1, 1, 1]],
  store: [0.105, 0.53, [2, 2.2, 2.3]],
  metal: [0.36, 0.44],
  'metal-rail': [0.36, 0.44],
  wire: [0.7, 0.28, [0.035, 0.03, 0.028]],
  brick: [0.79, 0, [3.2, 4.3, 4.9], 'brick_wall_02'],
  plaster: [0.89, 0, [5.2, 8.4, 20.2], 'clay_plaster'],
  columns: [0.83, 0, [1.7, 1.7, 1.7], 'gravel_concrete'],
  'car-paint': [0.225, 0.56, [0.77, 0.8, 0.84]],
  'car-body': [0.44, 0.23],
  'car-glass': [0.095, 0.49, [0.08, 0.135, 0.18]],
  'car-front': [0.19, 0.37],
  'car-rear': [0.21, 0.27],
  'verdi-glass': [0.22, 0.29, [1.22, 1.25, 1.26]],
  'car-plate': [0.48, 0.12],
};
export function surface({ kind, map }) {
  const [roughness, metallic, tint = [1, 1, 1], scan] = finishes[kind] || [0.72, 0];
  const street = kind === 'road' || kind === 'road_concrete';
  return {
    kind,
    roughness,
    metallic,
    tint,
    street,
    coat: kind === 'car-paint',
    map: map || (scan && diffuse(scan)),
    alpha: kind.startsWith('leaves'),
    normal: street
      ? normal('asphalt_02')
      : scan && scan !== 'gravel_concrete' && scan !== 'leafy_grass'
        ? normal(scan)
        : null,
  };
}

export const poses = [
  ['Rivera', [-2.7, -2.65, 1.48], [4.15, 2.94, 1.31], 49],
  ['Sedán', [6.8, -2.45, 1.28], [3.16, 2.6, 1.19], 43],
  ['Comercios', [-4, -2.6, 1.13], [2.55, 5, 1.65], 53],
  // Same horizontal position and heading as the March 2026 Rivera photo.
  ['Vereda', [-4.13, 2.66, 1.68], [9.435, 6.12, 1.68], 56],
];
export function shot(i, t = 0) {
  const [, eye, aim, fov] = poses[i];
  return { eye: roadPoint(eye[0] + t, eye[1], eye[2]), aim: roadPoint(...aim), fov: (fov * Math.PI) / 180 };
}

export const reflectors = (s) =>
  s.street || s.coat || ['car-glass', 'store', 'window', 'display'].includes(s.kind);
export const casts = (s) => !s.street && !['ground', 'mark', 'sky', 'contact'].includes(s.kind);
