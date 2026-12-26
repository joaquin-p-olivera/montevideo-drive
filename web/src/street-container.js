import * as Geo from './geometry/index.js';

// The surveyed origins and headings stay on the original instanced mesh.
// Colours are linear, including the darker folds in the galvanized sheet.
export function containerGeometry(near = true, openBody = false) {
  const parts = [];
  const steel = [0.23, 0.24, 0.255],
    iron = [0.068, 0.072, 0.079],
    rubber = [0.021, 0.023, 0.025];
  const enamel = [0.73, 0.72, 0.63],
    red = [0.62, 0.025, 0.017];
  function add(geometry, rgb) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    const color = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < color.length; i += 3) color.set(rgb, i);
    g.setAttribute('color', new Geo.Attribute(color, 3));
    parts.push(g);
  }
  const box = (x, y, z, w, h, d, c) => add(Geo.box(w, h, d).translate(x, y, z), c);
  if (openBody) {
    // Hollow shell for a separate working lid and reachable contents.
    for (const sign of [-1, 1]) {
      box(0, 0.68, sign * 0.55, 1.78, 1.02, 0.03, steel);
      box(sign * 0.876, 0.68, 0, 0.028, 1.02, 1.13, steel);
      box(0, 1.175, sign * 0.56, 1.85, 0.07, 0.07, iron);
      box(sign * 0.89, 1.175, 0, 0.07, 0.07, 1.19, iron);
    }
    box(0, 0.9, 0, 1.74, 0.02, 1.1, rubber);
  } else {
    box(0, 0.68, 0, 1.78, 1.02, 1.13, steel);
    box(0, 1.175, 0, 1.85, 0.07, 1.19, iron);
  }
  box(0, near ? 0.155 : 0.1, 0, 1.84, near ? 0.09 : 0.2, 1.18, iron);
  // Axis along X, arc above the lip. The end caps close both ends.
  function lid(x, length, r, band, c) {
    add(
      Geo.cylinder(r, r, length, near ? 16 : 8, 1, band, -Math.PI / 2, Math.PI)
        .rotateZ(Math.PI / 2)
        .rotateX(-Math.PI / 2)
        .scale(1, 0.45, 1)
        .translate(x, 1.21, 0),
      c
    );
  }
  if (!openBody) lid(0, 1.81, 0.59, false, [0.32, 0.33, 0.35]);
  for (const side of [-1, 1]) {
    if (!near) {
      for (const dir of [-1, 1]) box(dir * 0.84, 0.79, side * 0.53, 0.134, 0.777, 0.132, [0.48, 0.17, 0.14]);
      continue;
    }
    if (!openBody) lid(0.69 * side, 0.034, 0.605, true, steel);
    box(0.9 * side, 0.57, 0, 0.036, 0.73, 0.115, iron);
    add(
      Geo.cylinder(0.104, 0.104, 0.054, 10)
        .rotateZ(Math.PI / 2)
        .translate(0.913 * side, 1.14, 0),
      steel
    );
    for (const z of [-0.45, 0.45]) {
      add(
        Geo.cylinder(0.084, 0.084, 0.082, 8)
          .rotateX(Math.PI / 2)
          .translate(0.72 * side, 0.084, z),
        rubber
      );
    }
    for (const y of [0.32, 0.53, 0.74, 0.95]) {
      box(0, y, 0.574 * side, 1.62, 0.035, 0.03, [0.175, 0.18, 0.19]);
      box(0.893 * side, y, 0, 0.024, 0.035, 1.01, [0.175, 0.18, 0.19]);
    }
    box(0, 0.27, 0.606 * side, 0.84, 0.039, 0.068, iron);
    box(0, 1.217, 0.588 * side, 1.81, 0.046, 0.035, steel);
    // Flat decals on both approaches. Shear each stripe within its guard.
    function decal(g, x, y, z, c, end = false) {
      add(g.rotateY((end ? Math.PI / 2 : 0) + (side < 0 ? Math.PI : 0)).translate(x, y, z), c);
    }
    for (const dir of [-1, 1]) {
      box(dir * 0.84, 0.79, side * 0.53, 0.134, 0.777, 0.132, steel);
      for (let k = 0; k < 6; k++) {
        for (const end of [false, true]) {
          const stripe = Geo.quad(0.116, 0.103);
          stripe.applyMatrix4(new Geo.Pose().makeShear(0.68 * dir * side, 0, 0, 0, 0, 0));
          decal(
            stripe,
            end ? 0.91 * side : 0.84 * dir,
            0.53 + k * 0.102,
            end ? 0.53 * dir : 0.6 * side,
            k % 2 ? red : enamel,
            end
          );
        }
      }
    }
    decal(Geo.quad(0.37, 0.36), 0.43 * side, 0.87, 0.594 * side, enamel);
    decal(Geo.annulus(0.127, 0.153, 20), 0.43 * side, 0.87, 0.597 * side, red);
    decal(Geo.quad(0.027, 0.163), 0.385 * side, 0.87, 0.598 * side, rubber);
    for (const y of [0.8, 0.87, 0.94]) decal(Geo.quad(0.1, 0.024), 0.43 * side, y, 0.598 * side, rubber);
    decal(Geo.quad(0.028, 0.28).rotateZ(0.76), 0.43 * side, 0.87, 0.601 * side, red);
  }
  return Geo.combine(parts);
}
