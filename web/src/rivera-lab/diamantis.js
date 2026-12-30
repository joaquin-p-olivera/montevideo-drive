import { glass, railingGlass, METAL, PLASTER } from '../exterior.js';

// Ground-floor chords in the Solano survey basis, ordered along Rivera.
// Share the endpoints between the physical frames and the interior rays.
export const lobbies = [
  [123.98, 12.67, 121.46, 31.3],
  [118.25, 52.53, 115.79, 69.35],
  [112.7, 91.27, 110.06, 109.21],
];

const aluminium = 0xbac1c2;
const steel = 0x515154;

// Rivera, Mapillary 482303326220669, 496608978451606 and 368341884606105.
// The same pale fascia crosses both terraces. The grade, not a stepped
// floor, reveals the lower windows as the street descends to the east.
export function podium(box, bay, w) {
  const n = Math.round(w / 4.9);
  const step = w / n;
  box(w / 2, -6, 0.23, w, 6, 1.15, 0x565555, PLASTER);
  // Smooth painted panels with fine joints instead of the rough clay wall finish.
  box(w / 2, -1.2, 0.92, w, 1.2, 0.38, 0xeeeae5, 0);
  box(w / 2, -1.3, 0.96, w, 0.1, 0.36, 0x736f6b, METAL);
  box(w / 2, -0.05, 0.99, w, 0.09, 0.33, aluminium, METAL);
  const joints = Math.round(w / 1.48);
  for (let i = 1; i < joints; i++) {
    box((i * w) / joints, -1.2, 1.11, 0.014, 1.15, 0.012, 0x878586);
  }
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) * step;
    const width = step - 0.46;
    box(u, -4.95, 0.86, width, 3.32, 0.1, glass);
    for (const offset of [-0.5, -0.32, 0, 0.32, 0.5]) {
      box(u + width * offset, -4.95, 0.948, 0.043, 3.32, 0.08, aluminium, METAL);
    }
    for (const h of [-2.62, -1.66]) box(u, h, 0.95, width, 0.047, 0.085, aluminium, METAL);
  }
  if (!bay) return;
  // Glass guard along the open terrace between towers.
  box(w / 2, 0, 0.9, w, 1.01, 0.045, railingGlass);
  box(w / 2, 1, 0.9, w, 0.055, 0.075, steel);
  for (let i = 0; i <= n * 2; i++) box((i * step) / 2, 0, 0.9, 0.04, 1, 0.06, steel);
}

// Mapillary 1430037115260577 and 2647459282361302 show fixed glazing
// even at the uphill corner. The covered stairs are on Solano López.
export function diamantis(box, _bay, w) {
  podium(box, null, w);
  const n = Math.round(w / 1.62);
  // The outer face at 0.77 m is also the lobby ray origin in rivera-probes.
  box(w / 2, 0, 0.22, w, 4.9, 1.1, glass);
  for (let i = 0; i <= n; i++) {
    box((i * w) / n, 0, 0.81, 0.052, 4.9, 0.095, aluminium, METAL);
  }
  for (const h of [2.02, 2.75, 4.15]) box(w / 2, h, 0.81, w, 0.046, 0.085, aluminium, METAL);
  box(w / 2, 4.8, 0.46, w + 0.15, 0.19, 1.92, 0x787571);
  box(w / 2, 4.97, 0.5, w + 0.23, 0.58, 1.93, 0xd6d0c4, PLASTER);
  box(w / 2, 5.5, 1.47, w, 0.068, 0.114, 0x59544d, METAL);
  box(w / 2, 5.025, 1.48, w, 0.061, 0.12, 0xbab3a6, PLASTER);
  box(w / 2, 5.55, 1.36, w, 0.94, 0.08, railingGlass);
  box(w / 2, 6.48, 1.36, w, 0.055, 0.09, steel);
  for (let i = 0; i <= n; i++) box((i * w) / n, 5.55, 1.36, 0.05, 0.94, 0.08, steel);
}
