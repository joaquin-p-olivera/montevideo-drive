// Called once per presented view. Discard history on teleports, lens
// changes and abrupt pans without perturbing the simulation camera.
export function historySample(previous, eye, aim, fov) {
  const dir = aim.map((v, i) => v - eye[i]);
  const len = Math.hypot(...dir) || 1;
  const axis = dir.map((v) => v / len);
  const distance = previous ? Math.hypot(...eye.map((v, i) => v - previous.eye[i])) : Infinity;
  const turn = previous ? Math.hypot(...axis.map((v, i) => v - previous.axis[i])) : Infinity;
  const cut = !previous || distance > 3 || turn > 0.27 || Math.abs(previous.fov - fov) > 0.075;
  const factor = cut ? 1 : 0.24 + 0.25 * Math.min(1, distance * 2) + 0.24 * Math.min(1, turn * 30);
  return { eye: [...eye], axis, fov, cut, factor };
}
