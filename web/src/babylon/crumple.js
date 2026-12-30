import { VertexBuffer } from '@babylonjs/core';

const fade = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => fade(x) ** 2 * (3 - 2 * fade(x));

// Re-evaluate the metal from its undeformed shape once per impact. All
// adjoining pieces (including the taxi's hinged doors) share body coordinates.
export function deform(rest, out, zones, signal = false) {
  for (let i = 0; i < rest.length; i += 3) {
    const x = rest[i],
      y = rest[i + 1],
      z = rest[i + 2];
    const side = smooth(0.5 + z / 0.84);
    const base = x > 0 ? 0 : 2;
    const dent = zones[base] * (1 - side) + zones[base + 1] * side;
    const wall = zones[4] * (1 - side) + zones[5] * side;
    const end = smooth((Math.abs(x) - 1.35) / 0.84);
    const bumper = 1 - smooth((y - 0.38) / 0.22);
    const hood = smooth((y - 0.5) / 0.24) * (1 - smooth((y - 0.83) / 0.35));
    const fold = Math.sin(14 * x + 2 * z) + 0.45 * Math.sin(26 * x - 6 * z);
    // A rigid centre section keeps the plate and badge attached across
    // adjacent panels with different triangle densities.
    const corner = smooth((Math.abs(z) - 0.26) / 0.36);
    const center = Math.min(zones[base], zones[base + 1]);
    const pressure = (center + (dent - center) * corner) * end;
    const door =
      wall *
      smooth((Math.abs(z) - 0.54) / 0.3) *
      (1 - smooth((Math.abs(x) - 0.45) / 0.84)) *
      (1 - smooth((y - 0.75) / 0.52));
    out[i] = x - Math.sign(x) * pressure * (0.25 + corner * (0.035 * fold - 0.085 * bumper));
    out[i + 1] = y + pressure * (hood * (0.115 + 0.055 * fold) - bumper * 0.095 * corner) - door * 0.025;
    out[i + 2] = z - Math.sign(z) * (door * (0.14 + 0.032 * fold) + pressure * (0.041 - 0.09 * bumper));
    if (signal && zones[base + Number(z > 0)] >= 0.58) out[i] = out[i + 1] = out[i + 2] = 0;
  }
}

export function crumple(shell) {
  let previous, panels;
  return (damage) => {
    if (previous === damage) return;
    previous = damage;
    if (!panels) {
      panels = shell
        .getChildMeshes()
        .filter(
          (m) =>
            !m.isAnInstance &&
            m.isVerticesDataPresent(VertexBuffer.PositionKind) &&
            (m.parent === shell || m.parent.name.startsWith('C-Elysée hinge ')) &&
            !/steering wheel/.test(m.name)
        )
        .map((mesh) => {
          const rest = Float32Array.from(mesh.getVerticesData(VertexBuffer.PositionKind));
          const out = rest.slice();
          mesh.setVerticesData(VertexBuffer.PositionKind, out, true);
          return { mesh, rest, out, signal: mesh.name.endsWith('indicator') };
        });
    }
    for (const { mesh, rest, out, signal } of panels) {
      if (damage) deform(rest, out, damage.zones, signal);
      else out.set(rest);
      mesh.updateVerticesData(VertexBuffer.PositionKind, out, true);
    }
  };
}
