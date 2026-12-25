// Wire order and millimetre units match regional_playable_architecture.py.
const kinds = ['window', 'door', 'garage', 'grille', 'shutter', 'iron', 'parapet', 'shopfront'];
const insets = [null, 'fanlight', 'panel', 'transom', 'stepped', 'steel', 'divided', 'fin'];
const stride = 14;
const roughness = { plaster: 0.78, brick: 0.82, glass: 0.14, concrete: 0.86, wood: 0.59, metal: 0.38 };

function check(valid) {
  if (!valid) throw Error('Invalid street architecture');
}

export function decodeArchitecture(plans, parts, raw) {
  const walls = new Map();
  check(Array.isArray(plans));
  for (const { slot, plane, accent, courses, bays } of plans) {
    check(Number.isInteger(slot) && parts[slot]?.lod === 'far');
    const wall = parts[slot].wall;
    check(!walls.has(wall));
    const panels = new Map();
    let surface;
    let count = 0;
    for (const part of parts) {
      if (part.wall !== wall) continue;
      if (['brick', 'plaster', 'concrete'].includes(part.material)) {
        check(!surface);
        surface = part;
      } else {
        check(!panels.has(part.material));
        panels.set(part.material, { points: part.position, offset: 0 });
        count += part.position.length / 12;
      }
    }
    const bytes = raw(bays);
    check(surface && count && bytes.length === stride * count);
    walls.set(wall, decodePlan({ plane, accent, courses }, surface, bytes, panels));
  }
  return walls;
}

export function decodeEstimates(plans, raw, seen) {
  check(Array.isArray(plans) && plans.length);
  const walls = new Map();
  for (const plan of plans) {
    const { wall, material, tint, bays } = plan;
    check(typeof wall === 'string' && /^[a-f0-9]{24}$/.test(wall) && !seen.has(wall));
    check(
      ['plaster', 'brick', 'concrete'].includes(material) &&
        Array.isArray(tint) &&
        tint.length === 3 &&
        tint.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)
    );
    const bytes = raw(bays);
    check(bytes.length % stride === 0);
    const surface = { wall, material, color: new Uint8Array(tint), roughness: roughness[material] };
    walls.set(wall, decodePlan(plan, surface, bytes, null));
    seen.add(wall);
  }
  return walls;
}

function decodePlan({ plane, accent, courses, fold }, surface, bytes, panels) {
  check(Array.isArray(plane) && plane.length === 7 && plane.every(Number.isFinite));
  const [px, py, pz, ux, uz, width, height] = plane;
  check(Math.abs(Math.hypot(ux, uz) - 1) < 0.001 && width > 0 && height > 0);
  check(
    Array.isArray(accent) &&
      accent.length === 3 &&
      accent.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  );
  check(Number.isInteger(courses) && courses >= 1 && courses <= 3);
  if (fold !== undefined) {
    check(!panels && Array.isArray(fold) && fold.length === 4 && fold.every(Number.isFinite));
    const [pivot, depth, left, right] = fold;
    check(
      pivot > 0.099 &&
        pivot < width - 0.099 &&
        Math.max(Math.abs(left), Math.abs(right)) <= 0.02 &&
        Math.max(
          Math.abs(depth),
          Math.abs(depth - left * pivot),
          Math.abs(depth + right * (width - pivot))
        ) <= 0.025001
    );
  }
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const openings = [];
  for (let i = 0; i < bytes.length; i += stride) {
    const x = data.getUint16(i, true) / 1000,
      y = data.getUint32(i + 2, true) / 1000;
    const w = data.getUint16(i + 6, true) / 1000,
      h = data.getUint16(i + 8, true) / 1000;
    const code = bytes[i + 10],
      kind = kinds[code & 127],
      candidate = code >= 128;
    const inset = insets[bytes[i + 11]],
      drop = bytes[i + 12] / 100,
      shade = bytes[i + 13];
    check(kind && inset !== undefined && drop <= 1 && (!candidate || (code <= 130 && !inset)));
    if (kind === 'iron' || kind === 'parapet') check(y >= 0.14 && x >= 0.11 && x + w + 0.11 <= width);
    if (kind === 'shopfront')
      check(y < 0.3 && y + h + 0.55 <= height && x >= 0.055 && x + w + 0.055 <= width);
    if (kind === 'door' && !candidate) check(h >= 2.12);
    check(w >= 0.39 && h >= 0.49 && x + w <= width + 0.002 && y + h <= height + 0.002);
    // Bind each bay to its unmodified distance mesh. Only the sill of a
    // balcony or display can move. Every other edge must agree within 2 mm.
    if (panels) {
      const panel = panels.get(kind === 'door' ? 'wood' : kind === 'garage' ? 'metal' : 'glass');
      check(panel);
      const { points, offset } = panel;
      const lift =
        kind === 'iron' || kind === 'parapet' ? 0.88 : kind === 'shopfront' ? points[offset + 1] - py - y : 0;
      check(lift >= 0 && lift < 1);
      for (let j = 0; j < 4; j++) {
        const along = x + (j === 1 || j === 2 ? w : 0),
          k = offset + 3 * j;
        check(
          Math.abs(points[k] - px - along * ux) < 0.002 &&
            Math.abs(points[k + 2] - pz - along * uz) < 0.002 &&
            Math.abs(points[k + 1] - py - y - (j < 2 ? lift : h)) < 0.002
        );
      }
      panel.offset += 12;
    }
    openings.push({ x, y, w, h, kind, inset, drop, shade, candidate });
  }
  openings.sort((a, b) => a.x - b.x);
  for (let i = 0; i < openings.length; i++) {
    const a = openings[i];
    for (let j = i + 1; j < openings.length && openings[j].x < a.x + a.w - 0.001; j++) {
      const b = openings[j];
      check(b.y >= a.y + a.h - 0.001 || a.y >= b.y + b.h - 0.001);
    }
  }
  return { plane, accent, courses, openings, surface, fold };
}

// Cut the masonry around the detailed openings, then connect each recess to
// the wall plane. Local axes are horizontal, up and out toward the street.
export function buildArchitecture({ plane, accent, courses, openings, surface, fold }, estimated = false) {
  const [px, py, pz, ux, uz, width, height] = plane;
  const parts = new Map();
  const result = [];
  function flush(close) {
    for (const part of parts.values())
      result.push({
        ...part,
        close,
        position: new Float32Array(part.position),
        color: new Uint8Array(part.color),
      });
    parts.clear();
  }
  const masonry = [surface.material, surface.color.subarray(0, 3)];
  const stone = ['concrete', [149, 136, 111]];
  const trim = ['metal', accent];
  const wood = ['wood', [39, 14, 6]];
  function quad(finish, x, y, d, rx, ry, rd, vx, vy, vd) {
    // Split rectilinear strips at the mesh crease before displacing vertices.
    // Keep both distance levels and the sides of the recess on the same seam.
    if (fold && x < fold[0] - 0.00001 && x + rx + vx > fold[0] + 0.00001) {
      const split = fold[0] - x;
      if (rx > 0 && !ry && !rd && !vx) {
        quad(finish, x, y, d, split, 0, 0, 0, vy, vd);
        quad(finish, fold[0], y, d, rx - split, 0, 0, 0, vy, vd);
        return;
      }
      if (vx > 0 && !vy && !vd && !rx) {
        quad(finish, x, y, d, 0, ry, rd, split, 0, 0);
        quad(finish, fold[0], y, d, 0, ry, rd, vx - split, 0, 0);
        return;
      }
    }
    const [material, rgb] = finish;
    let part = parts.get(material);
    if (!part) {
      part = {
        wall: surface.wall,
        material,
        roughness: material === surface.material ? surface.roughness : roughness[material],
        position: [],
        color: [],
      };
      parts.set(material, part);
    }
    function point(a, b, c, top = false) {
      const depth = fold ? c + fold[1] + (a - fold[0]) * (a < fold[0] ? fold[2] : fold[3]) : c;
      part.position.push(px + ux * a - uz * depth, py + b, pz + uz * a + ux * depth);
      // Suggest sky reflection on opaque panes and darken deep reveals.
      const light = material === 'glass' ? (top ? 1.55 : 0.54) : c < -0.1 ? 0.68 : 1;
      part.color.push(
        Math.min(255, rgb[0] * light),
        Math.min(255, rgb[1] * light),
        Math.min(255, rgb[2] * light),
        255
      );
    }
    point(x, y, d);
    point(x + rx, y + ry, d + rd);
    point(x + rx + vx, y + ry + vy, d + rd + vd, true);
    point(x + vx, y + vy, d + vd, true);
  }
  function face(mat, x, y, w, h, d = 0) {
    if (w > 0.0001 && h > 0.0001) quad(mat, x, y, d, w, 0, 0, 0, h, 0);
  }
  function returns(mat, x, y, w, h, d, back) {
    const depth = d - back;
    quad(mat, x, y, back, 0, 0, depth, 0, h, 0);
    quad(mat, x + w, y, back, 0, h, 0, 0, 0, depth);
    quad(mat, x, y, back, w, 0, 0, 0, 0, depth);
    quad(mat, x, y + h, back, 0, 0, depth, w, 0, 0);
  }
  function ledge(mat, x, y, w, h, d) {
    face(mat, x, y, w, h, d);
    returns(mat, x, y, w, h, d, 0);
  }

  const levels = [...new Set([0, height, ...openings.flatMap((o) => [o.y, o.y + o.h])])].sort(
    (a, b) => a - b
  );
  for (let i = 1; i < levels.length; i++) {
    const low = levels[i - 1],
      high = levels[i];
    let cursor = 0;
    for (const { x, y, w, h } of openings) {
      if (y >= high || y + h <= low) continue;
      face(masonry, cursor, low, x - cursor, high - low);
      cursor = x + w;
    }
    face(masonry, cursor, low, width - cursor, high - low);
  }
  // The two generated levels share exactly the same cut masonry. Keep it
  // in the static prefix and swap only flat panes for recessed fittings.
  if (estimated) {
    flush(null);
    for (const { x, y, w, h, kind } of openings) {
      const panel = kind === 'door' ? wood : kind === 'garage' ? trim : ['glass', [10, 19, 28]];
      face(panel, x, y, w, h);
    }
    flush(false);
  }
  const free = height - levels.at(-2);
  for (let i = 0; i < courses && free >= 0.12 + i * 0.07; i++) {
    ledge(stone, 0, height - 0.12 - i * 0.07, width, i ? 0.07 : 0.12, 0.09 + 0.055 * (courses - i - 1));
  }
  for (const { x, y, w, h, kind, inset, drop, shade, candidate } of openings) {
    const top = y + h,
      mid = x + w / 2;
    const linear = (v) => Math.round(255 * ((v / 255 + 0.055) / 1.055) ** 2.4);
    const glass = ['glass', [linear(shade), linear(shade * 1.3), linear(shade * 1.5)]];
    face(kind === 'door' ? wood : kind === 'garage' ? ['metal', [42, 50, 52]] : glass, x, y, w, h, -0.13);
    returns(masonry, x, y, w, h, -0.13, 0);
    for (const a of [x, x + w - 0.06]) face(trim, a, y, 0.06, h, -0.065);
    for (const b of [y, top - 0.06]) face(trim, x + 0.06, b, w - 0.12, 0.06, -0.065);
    if (kind === 'door') {
      face(['metal', [162, 96, 31]], x + w - 0.18, y + 0.4 * h, 0.045, 0.12 * h, -0.035);
      if (!candidate) {
        for (const offset of [0.16, 0.57, 0.98]) {
          returns(wood, x + 0.13, y + offset, w - 0.38, 0.32, -0.103, -0.13);
          face(['wood', [57, 23, 10]], x + 0.13, y + offset, w - 0.38, 0.32, -0.103);
        }
        face(glass, x + 0.1, y + 1.52, w - 0.2, 0.6, -0.11);
        face(trim, mid - 0.016, y + 1.52, 0.032, 0.6, -0.085);
      }
      continue;
    }
    if (kind === 'garage') {
      for (let i = 1; i <= Math.min(30, (h - 0.08) / 0.25); i++)
        face(trim, x + 0.06, y + 0.25 * i, w - 0.12, 0.025, -0.1);
      continue;
    }
    face(trim, mid - 0.022, y + 0.06, 0.044, h - 0.12, -0.076);
    if (inset === 'divided' || inset === 'steel') {
      for (const f of [0.33, 0.66]) face(trim, x + 0.06, y + h * f, w - 0.12, 0.027, -0.054);
      if (inset === 'steel')
        for (const f of [0.25, 0.75]) face(trim, x + w * f - 0.013, y + 0.06, 0.026, h - 0.12, -0.068);
    } else if (inset === 'fin') {
      for (const a of [x + 0.055, x + w - 0.105]) ledge(stone, a, y + 0.06, 0.05, h - 0.12, 0.055);
    } else if (inset === 'stepped') {
      for (let i = 0; i < 3; i++) {
        const offset = 0.03 + i * w * 0.115;
        face(stone, x + offset, top - 0.075 * (i + 1), w - 2 * offset, 0.075, -0.015 - 0.015 * i);
      }
    } else if (inset) {
      face(trim, x + 0.06, top - 0.31, w - 0.12, 0.044, -0.045);
      if (inset === 'panel') face(stone, x + 0.06, top - 0.26, w - 0.12, 0.19, -0.051);
      if (inset === 'fanlight')
        for (const f of [-0.34, -0.17, 0.17, 0.34])
          quad(trim, mid, top - 0.266, -0.059, 0.018, 0, 0, f * w, 0.2, 0);
    }

    if (kind === 'iron' || kind === 'parapet') {
      const a = x - 0.11,
        span = w + 0.22,
        depth = 0.82;
      ledge(stone, a, y - 0.14, span, 0.14, depth);
      const iron = kind === 'iron';
      for (const edge of [a, a + span]) {
        if (iron) {
          for (let i = 1; i <= 6; i++) quad(trim, edge, y, i * 0.13, 0, 0, 0.028, 0, 0.98, 0);
          quad(trim, edge, y + 0.12, 0, 0, 0, depth, 0, 0.032, 0);
        } else quad(masonry, edge, y, 0, 0, 0, depth - 0.025, 0, 0.96, 0);
        quad(trim, edge, y + 0.96, 0, 0, 0, depth, 0, 0.062, 0);
      }
      if (iron) {
        const n = Math.min(18, Math.ceil(span / 0.135));
        for (let i = 0; i <= n; i++) face(trim, a + (i * (span - 0.028)) / n, y, 0.028, 0.98, depth - 0.018);
        face(trim, a, y + 0.12, span, 0.032, depth);
      } else face(masonry, a, y, span, 0.96, depth - 0.025);
      face(trim, a, y + 0.96, span, 0.062, depth);
      quad(trim, a, y + 1.022, depth, span, 0, 0, 0, 0, -0.08);
    } else {
      if (y >= 0.075) ledge(stone, x - 0.065, y - 0.075, w + 0.13, 0.075, 0.105);
      if (kind === 'grille') {
        const n = Math.min(16, Math.ceil(w / 0.15));
        for (let i = 1; i < n; i++) face(trim, x + (i * w) / n - 0.013, y, 0.026, h, 0.032);
        for (const f of [0.22, 0.78]) face(trim, x, y + h * f, w, 0.034, 0.04);
      } else if (kind === 'shutter') {
        face(stone, x, top - drop * h, w, drop * h, -0.015);
        for (let i = 1; i < (drop * h) / 0.105 && i <= 16; i++)
          face(trim, x, top - 0.105 * i, w, 0.012, -0.008);
      } else if (kind === 'shopfront') {
        ledge(trim, x - 0.055, top + 0.26, w + 0.11, 0.29, 0.065);
        for (let i = 0; i < 7; i++) {
          const mat = i % 2 ? stone : trim;
          quad(mat, x + (i * w) / 7, top + 0.24, 0, w / 7, 0, 0, 0, -0.23, 0.67);
          face(mat, x + (i * w) / 7, top - 0.095, w / 7, 0.105, 0.67);
        }
      }
    }
  }
  flush(true);
  return result;
}
