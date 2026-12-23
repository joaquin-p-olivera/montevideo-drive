export const DIRECT = 17; // radius of the original direct pool
export const REACH = 38; // outer limit of scattered street light
// Accumulate the direct pool and a broad, weak skirt separately in RG.
// G is scratch space until we encode elevation. A single red value then
// drives the existing shader, without extra per-frame light samples.
export function lampProfile(distance) {
  const direct = Math.max(0, 1 - (distance / DIRECT) ** 2) * (1 + (distance / 8.5) ** 2) ** -1.5;
  const scattered = Math.max(0, 1 - (distance / REACH) ** 2) ** 2;
  return [Math.round(170 * direct), Math.round(29 * scattered)];
}

export function lampLevel(direct, scattered) {
  // Only fill the gaps. Do not increase the peak under a lamp or let
  // several distant lamps make an intersection as bright as a lamp head.
  return Math.round(direct + Math.min(scattered, 42) * Math.max(0, 1 - direct / 84));
}

export function smoothstep(x, lo, hi) {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}
