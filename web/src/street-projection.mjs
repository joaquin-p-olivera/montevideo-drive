export function faceUp(posLocal, index) {
  // local coords are z-up: flip any triangle whose normal points down
  const idx = index.slice();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3,
      b = idx[t + 1] * 3,
      c = idx[t + 2] * 3;
    const ux = posLocal[b] - posLocal[a],
      uy = posLocal[b + 1] - posLocal[a + 1];
    const vx = posLocal[c] - posLocal[a],
      vy = posLocal[c + 1] - posLocal[a + 1];
    if (ux * vy - uy * vx < 0) {
      const tmp = idx[t + 1];
      idx[t + 1] = idx[t + 2];
      idx[t + 2] = tmp;
    }
  }
  return idx;
}

// Non-indexed Y-up positions -> uv in a frame turned with the nearest curb (per triangle, so
// neighbouring triangles along one street share a continuous tiling).
export function streetAlignedUV(pos, dirs, scale, rambla = null, edges = []) {
  const n = pos.length / 3,
    uv = new Float32Array(n * 2);
  const edgeDir = (x, y) => {
    let best = Infinity,
      ang = 0;
    for (const line of edges)
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = line[i - 1],
          [bx, by] = line[i];
        const dx = bx - ax,
          dy = by - ay,
          l2 = dx * dx + dy * dy || 1;
        const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
        const d = (ax + u * dx - x) ** 2 + (ay + u * dy - y) ** 2;
        if (d < best) {
          best = d;
          ang = Math.atan2(dy, dx);
        }
      }
    return ang;
  };
  for (let t = 0; t < n; t += 3) {
    let cx = 0,
      cy = 0;
    for (let k = 0; k < 3; k++) {
      cx += pos[(t + k) * 3];
      cy += -pos[(t + k) * 3 + 2];
    }
    const a = rambla && rambla[t] > 0.5 && edges.length ? edgeDir(cx / 3, cy / 3) : dirs.near(cx / 3, cy / 3);
    const c = Math.cos(a),
      s = Math.sin(a);
    for (let k = 0; k < 3; k++) {
      const x = pos[(t + k) * 3],
        y = -pos[(t + k) * 3 + 2];
      uv[(t + k) * 2] = (x * c + y * s) / scale;
      uv[(t + k) * 2 + 1] = (-x * s + y * c) / scale;
    }
  }
  return uv;
}

// 1 for sidewalk triangles on the Rambla promenade (IM cb_AceraRambla outline exported in props.rambla)
export function ramblaMask(pos, rambla) {
  const n = pos.length / 3,
    out = new Float32Array(n);
  const rings = (rambla && rambla.walk) || [];
  if (!rings.length) return out;
  const inside = (x, y) => {
    let c = false;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i],
          [xj, yj] = ring[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
    }
    return c;
  };
  for (let t = 0; t < n; t += 3) {
    let cx = 0,
      cy = 0;
    for (let k = 0; k < 3; k++) {
      cx += pos[(t + k) * 3];
      cy += -pos[(t + k) * 3 + 2];
    }
    const v = inside(cx / 3, cy / 3) ? 1 : 0;
    out[t] = out[t + 1] = out[t + 2] = v;
  }
  return out;
}

// Continue the stone joints across subdivided segments, including
// on grades and around corners, without changing road or collision data.
export function curbStations(p, indices) {
  const u = new Float32Array(p.length / 3);
  let end = 0;
  for (let j = 0; j < p.length; j += 12) {
    if (!j || Math.hypot(p[j] - p[j - 9], p[j + 1] - p[j - 8]) > 0.025) end = 0;
    const k = j / 3;
    u[k] = u[k + 3] = end;
    end += Math.hypot(p[j + 3] - p[j], p[j + 4] - p[j + 1], p[j + 5] - p[j + 2]);
    u[k + 1] = u[k + 2] = end;
  }
  return Float32Array.from(indices, (i) => u[i]);
}
