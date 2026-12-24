import * as Geo from './geometry/index.js';

// Wall vertices from the municipal mesh in the local Solano frame. Only
// replace the painted balconies where the 3D assembly is actually present.
const plan = [
  [127.1, -28.7],
  [123.6, -24.8],
  [124.9, -18.9],
  [128.2, -16.5],
  [143.8, -11.7],
];
export const moreFront = plan.slice(1).map((p, i) => [864, ...plan[i], ...p]);

// Mapillary 1418194913855844 and March 2025 street reference. Offsets,
// railing sections and width of the inset are estimates in metres.
export const moreReturn = [
  [864, 143.8, -11.7, 151.23, -13.37],
  [864, 151.23, -13.37, 160.37, -15.56],
];

export function cornerBalconies(building, point, extend = false, block = false) {
  const [base, , , , , , , , , floor, groundFloor] = building;
  const curve = new Geo.Path(plan.map(([s, t]) => new Geo.Point(s, t, 0)));
  const path = curve.getSpacedPoints(26);
  const normals = path.map((_, i) => curve.getTangentAt(i / (path.length - 1)));
  const curvedCount = path.length;
  // Mapillary 1722182624999780 and 1303859088353561. The balconies
  // continue over Devoto to the vertical pier by the low wing. Append the
  // measured wall chords without resampling the curved corner or its inset.
  if (extend) {
    for (const [, s, t, x, y] of moreReturn) {
      path.push(new Geo.Point(x, y, 0));
      normals.push(new Geo.Point(x - s, y - t, 0).normalize());
    }
  }
  function at(i, d) {
    const p = path[i],
      n = normals[i];
    return new Geo.UV(...point(p.x - d * n.y, p.y + d * n.x));
  }
  // Short straight return either side of the recessed centre bay.
  const outline = path.flatMap((_, i) => {
    const d = i > 5 && i < 8 ? 0.84 : 1.86;
    if (i === 5)
      return [
        [i, d],
        [i, 0.84],
      ];
    if (i === 8)
      return [
        [i, 0.84],
        [i, d],
      ];
    return [[i, d]];
  });
  // Subdivide straight runs for glazing only. Collinear slab vertices
  // produced slivers with zero normals after conversion to float32.
  const slab = new Geo.Outline([
    ...path.map((_, i) => at(i, -0.68)),
    ...outline.map(([i, d]) => at(i, d)).reverse(),
  ]);
  const deck = Geo.extrude(slab, { depth: 0.24, bevelEnabled: false });
  deck.rotateX(-Math.PI / 2).translate(0, -0.2, 0);
  // Occlusion under the overhang increases towards the wall. Keep the
  // fascia pale even when the sky lights the soffit only indirectly.
  const { position, normal } = deck.attributes;
  const shade = new Geo.Attribute(new Float32Array(position.count * 3), 3);
  for (let i = 0; i < position.count; i++) {
    const p = new Geo.UV(position.getX(i), -position.getZ(i));
    let light = 1;
    if (normal.getY(i) < -0.9) {
      const outer = outline.some(([j, d]) => at(j, d).distanceToSquared(p) < 0.001);
      light = outer ? 0.6 : 0.18;
    }
    shade.setXYZ(i, light, light, light);
  }
  deck.setAttribute('color', shade);
  const metal = [],
    panels = [];
  function frame(geometry, tint = 0x24252b) {
    const color = new Geo.Pigment(tint);
    const values = new Geo.Attribute(new Float32Array(geometry.attributes.position.count * 3), 3);
    for (let i = 0; i < values.count; i++) values.setXYZ(i, color.r, color.g, color.b);
    geometry.setAttribute('color', values);
    metal.push(geometry);
  }
  function beam(a, b, h, height, width, tint) {
    const p = a.clone().lerp(b, 0.5);
    frame(
      Geo.box(a.distanceTo(b) + 0.018, height, width)
        .rotateY(Math.atan2(b.y - a.y, b.x - a.x))
        .translate(p.x, h + height / 2, -p.y),
      tint
    );
  }
  const edge = [];
  for (const [i, d] of outline) {
    const end = at(i, d - 0.085);
    if (i >= curvedCount) {
      const start = edge.at(-1);
      for (let j = 1; j < 6; j++) edge.push(start.clone().lerp(end, j / 6));
    }
    edge.push(end);
  }
  edge.unshift(at(0, 0));
  edge.push(at(path.length - 1, 0));
  edge.forEach((p, i) => {
    frame(Geo.box(0.048, 1.02, 0.048).translate(p.x, 0.55, -p.y));
    if (!i) return;
    const prev = edge[i - 1];
    if (block) {
      // Recessed underside reveal and edge drip run parallel to each curved chord.
      beam(prev, p, -0.088, 0.044, 0.075, 0x424342);
      beam(prev, p, -0.178, 0.052, 0.102, 0xb5afa6);
      if (i % 2 === 0) frame(Geo.box(0.087, 0.112, 0.093).translate(p.x, 0.133, -p.y), 0x434341);
    }
    beam(prev, p, 0.04, 0.062, 0.075);
    beam(prev, p, 0.79, 0.027, 0.04);
    beam(prev, p, 1, 0.052, 0.078, i > 16 ? 0x8e9498 : 0x24252b);
    const a = prev.clone().lerp(p, 0.012),
      b = p.clone().lerp(prev, 0.012);
    panels.push(
      Geo.quad(a.distanceTo(b), 0.9)
        .rotateY(Math.atan2(b.y - a.y, b.x - a.x))
        .translate((a.x + b.x) / 2, 0.55, -(a.y + b.y) / 2)
    );
  });
  // The dark spine continues behind the inset on every floor.
  beam(at(6, 0.31), at(7, 0.31), 0, floor - 0.2, 0.65);
  // Broad, warm grey return behind the lighter straight railing on Solano.
  beam(at(15, 0.31), at(16, 0.31), 0, floor - 0.2, 0.84, 0x958d87);
  if (extend) beam(at(path.length - 1, -0.44), at(path.length - 1, 1.86), 0, floor - 0.2, 0.46, 0x766e6b);
  const levels = [];
  for (let h = groundFloor + floor; h < 75.7 - 1.6; h += floor) levels.push(base + h);
  function layer(name, geo, options) {
    const mesh = new Geo.Batch(geo, new Geo.Finish(options), levels.length);
    mesh.name = 'More Buceo ' + name;
    mesh.userData.moreReturn = extend;
    levels.forEach((z, i) => mesh.setMatrixAt(i, new Geo.Pose().makeTranslation(0, z, 0)));
    mesh.castShadow = !options.transparent;
    mesh.receiveShadow = true;
    return mesh;
  }
  return [
    layer('decks', deck, { color: 0xdad6ce, roughness: 0.84, vertexColors: true }),
    layer('frames', Geo.combine(metal), { vertexColors: true, roughness: 0.46, metalness: 0.32 }),
    layer('panels', Geo.combine(panels), {
      color: 0x637a89,
      metalness: 0.19,
      roughness: 0.13,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      side: Geo.doubleSide,
      forceSinglePass: true,
    }),
  ];
}
