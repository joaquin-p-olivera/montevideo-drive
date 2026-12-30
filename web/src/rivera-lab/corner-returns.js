// Shop fittings stay local to their surveyed wall chords in solano.js.
// Reference: Mapillary 1394730875792148, 1632134304603562 and 1250491820011044.
// Door divisions and the cut across the two projecting canopies are inferred.
import { METAL, PLASTER, STONE } from '../exterior.js';
const bronze = 0x282727;
const edge = 0xbab3a6;
const rust = 0xbd462d;

function storefront(box, w, d, count, bottom, top) {
  for (let i = 0; i <= count; i++) {
    const u = 0.12 + ((w - 0.24) * i) / count;
    box(u, bottom, d, 0.069, top - bottom, 0.078, bronze, METAL);
    box(u - 0.023, bottom, d + 0.043, 0.014, top - bottom, 0.013, 0x80766a, METAL);
    if (i === count) continue;
    const step = (w - 0.24) / count;
    box(u + step / 2, bottom + 0.85, d, step - 0.068, 0.48, 0.023, rust, METAL);
    box(u + step / 2, bottom + 0.85, d + 0.016, step - 0.068, 0.025, 0.012, 0xe29866, METAL);
  }
  box(w / 2, bottom - 0.64, d - 0.16, w, 0.68, 0.46, 0x4d4942, STONE);
  for (const y of [bottom, top - 0.53, top]) box(w / 2, y, d, w, 0.064, 0.085, bronze, METAL);
}
export function cutEntrance(box, bay, w, sign, threshold) {
  const foot = threshold(w / 2) + 0.05;
  box(w / 2, foot - 0.54, -0.31, w, 0.53, 0.64, 0x49443e, STONE);
  box(w / 2, foot, -0.42, w, 3.54, 0.22, 0x191a19);
  const door = 1.86;
  for (const x of [-1, 1]) {
    const span = (w - door) / 2;
    const u = w / 2 + (x * (door + span)) / 2;
    box(u, foot, -0.12, span, 3.23, 0.23, 0x413e38, METAL);
    box(u, foot + 0.35, 0.01, span - 0.18, 2.35, 0.06, 0x343536);
    for (const y of [0.55, 0.94, 1.37, 1.78, 2.17])
      box(u, foot + y, 0.049, span - 0.18, 0.045, 0.056, 0x86847c, METAL);
    box(u, foot + 1.02, 0.08, span - 0.12, 0.43, 0.018, rust, METAL);
    box(w / 2 + (x * door) / 2, foot, -0.11, 0.106, 3.31, 0.28, bronze, METAL);
    box(w / 2 + x * 0.095, foot + 0.89, -0.12, 0.036, 0.69, 0.071, 0xccccbd, METAL);
  }
  bay(w / 2, foot, door, 3.16, -0.28, 2);
  box(w / 2, foot - 0.055, -0.07, door, 0.06, 0.48, edge, METAL);
  box(w / 2, 4.53, -0.54, w + 0.08, 0.94, 1.16, 0xb3ac9d, PLASTER);
  box(w / 2, 4.47, -0.54, w + 0.09, 0.065, 1.18, bronze, METAL);
  sign('laika', 5.01, 0.061, '#c6bead', '#312d2c', w / 2, 2.89, 0.79);
  for (const y of [5.61, 5.96, 6.31]) box(w / 2, y, -0.07, w, 0.043, 0.058, edge, METAL);
  for (let i = 0; i < 6; i++) box(0.05 + (i * (w - 0.1)) / 5, 5.47, -0.07, 0.048, 0.87, 0.056, edge, METAL);
}

export function shopReturn(box, w, side) {
  const offset = side ? 3.14 : 0.71;
  storefront(box, w, offset, side ? 6 : 4, side ? 1.63 : 1.36, side ? 4.7 : 4.65);
  const pane = side ? 0.65 : 0.72;
  for (const x of side ? [2.2, 6, 9.6] : [w / 2]) {
    const span = side ? 1.53 : 2.28;
    box(x, 5.73, pane, span + 0.25, 0.092, 0.4, edge, PLASTER);
    box(x, 7.79, pane, span + 0.18, 0.16, 0.32, bronze, METAL);
    for (const sign of [-1, 1]) {
      box(x + sign * (span / 2 + 0.018), 5.8, pane - 0.08, 0.09, 1.99, 0.31, 0x8c4b24, PLASTER);
      box(
        x + sign * span * 0.24,
        5.87,
        pane - 0.021,
        span * 0.44,
        1.84,
        0.032,
        sign === 1 ? 0x354446 : 0x242824,
        METAL
      );
    }
    for (let i = 0; i < 7; i++) box(x, 7.66 - 0.06 * i, pane + 0.04, span, 0.047, 0.043, 0x978b72, METAL);
  }
  const face = side ? 3.43 : 2.13;
  box(w / 2, 4.65, face, w, 0.098, 0.11, bronze, METAL);
  for (const y of [5.5, 8.73]) box(w / 2, y, y > 8 ? 0.29 : face, w, 0.093, 0.19, edge, PLASTER);
  if (side) {
    for (const x of [0.16, w - 0.16]) box(x, 5.54, 1.72, 0.11, 0.8, 3.16, edge, METAL);
    box(w - 0.24, 1.22, 0.51, 0.13, 7.43, 0.145, 0x74543e, METAL);
  }
}

export function upperGrilles(box) {
  for (const x of [2.3, 5.9, 9.5, 13.1]) {
    for (const s of [-1, 1]) box(x + s * 1.237, 3.28, 0.09, 0.127, 2.44, 0.23, edge, PLASTER);
    box(x, 3.21, 0.124, 2.62, 0.14, 0.366, 0xa49986, PLASTER);
    box(x, 5.65, 0.093, 2.61, 0.137, 0.267, 0xd9cfbd, PLASTER);
    for (let i = 0; i < 3; i++)
      box(x + (i - 1) * 0.79, 3.46, 0.078, 0.744, 2.07, 0.023, i === 1 ? 0x394343 : 0x202828, METAL);
  }
}

export function pharmacyEdge(box, w) {
  // Dark baffle and fascia returns sit behind the existing illuminated sign.
  for (const y of [3.096, 3.84]) box(w / 2, y, 1.35, w + 0.31, 0.033, 0.12, bronze, METAL);
  const n = Math.max(1, Math.round(w / 2.2));
  for (let i = 0; i < n; i++) {
    const u = (w * (i + 0.5)) / n;
    box(u, 3.06, 1.07, 0.54, 0.053, 0.23, 0x353637, METAL);
    box(u, 3.044, 1.07, 0.45, 0.018, 0.13, 0xe4ddc6);
  }
  box(w / 2, 4.46, 0.61, w, 0.085, 1.55, 0x4e4843, METAL);
  for (let i = 0; i <= n; i++) box((w * i) / n, 3.88, 1.13, 0.038, 0.55, 0.063, 0x4d4e49, METAL);
}

// The towers share a slab datum. Only the uphill end is within a short
// flight of the walk. The downhill galleries have fixed glazing instead.
function lobbyPortal(box, pitch, drop) {
  const u = 2 * pitch;
  const span = 2 * pitch;
  const trim = 0xb9aa8f;
  const entry = drop >= 0 && drop <= 1.2;
  for (const sign of [-1, 1]) {
    const jamb = u + sign * pitch;
    box(jamb, 0, 0.99, 0.19, 3.48, 0.44, bronze, METAL);
    box(jamb, 0, 1.215, 0.105, 3.48, 0.035, trim, METAL);
    if (entry) {
      box(u + sign * 1.04, 0, 0.883, 0.082, 2.61, 0.109, trim, METAL);
      box(u + sign * 0.52, 0.05, 0.873, 0.96, 0.145, 0.084, bronze, METAL);
      box(u + sign * 0.15, 0.79, 1.018, 0.046, 1.13, 0.048, edge, METAL);
      for (const h of [0.87, 1.8]) box(u + sign * 0.15, h, 0.91, 0.035, 0.04, 0.22, bronze, METAL);
    }
  }
  box(u, 2.58, 0.893, span, 0.104, 0.135, trim, METAL);
  box(u, 3.41, 0.992, span, 0.15, 0.44, bronze, METAL);
  if (!entry) return;
  // A thin fascia over a deeper shadow line leaves the transom exposed.
  box(u, 3.21, 1.74, span + 0.61, 0.17, 1.92, bronze, METAL);
  box(u, 3.325, 1.75, span + 0.7, 0.11, 2.05, trim, METAL);
  box(u, 3.18, 1.78, span - 0.3, 0.04, 1.52, 0x9c7753, METAL);
  const steps = Math.max(1, Math.ceil(drop / 0.17));
  for (let i = 0; i < steps; i++) {
    const top = 0.045 - (i * drop) / steps;
    const depth = 1.02 + i * 0.3;
    box(u, -drop - 0.18, 0.85 + depth / 2, span + 0.28, top + drop + 0.18, depth, 0x928e86, STONE);
    box(u, top - 0.05, 0.85 + depth, span + 0.3, 0.05, 0.055, edge, METAL);
  }
}

export function podiumReturns(box, w, threshold) {
  const n = Math.round(w / 1.62);
  const pitch = w / n;
  lobbyPortal(box, pitch, -threshold(2 * pitch, 3));
  for (let i = 0; i < n; i++) {
    const x = (w * (i + 0.5)) / n;
    const width = w / n - 0.14;
    box(x, 4.85, 1.34, width, 0.081, 0.27, 0x2d3032, METAL);
    // The opaque spandrel projects past the 0.77 m glass surface.
    // Leave both entrance panes clear for the existing interior rays.
    if (i === 1 || i === 2) continue;
    box(x, 0.23, 0.785, width, 3.47, 0.022, [0x243537, 0x344042, 0x26343b, 0x404343][i % 4], METAL);
    box(x, 0.88, 0.845, width, 0.063, 0.109, 0x999990, METAL);
    if (i % 4 === 2) box(x, 3.19, 0.822, width, 0.58, 0.045, 0x504f4b, METAL);
  }
  box(w / 2, 5.5, 1.47, w, 0.068, 0.114, 0x59544d, METAL);
  box(w / 2, 5.025, 1.48, w, 0.061, 0.12, edge, PLASTER);
}

// March 2025 corner reference looking past the post on Solano. Keep the
// other fascia unlettered where the street sign obscures its identity.
export function neighboringShops(box, sign, w) {
  const span = w * 0.44;
  for (const x of [w * 0.25, w * 0.75]) {
    for (let j = 0; j <= 3; j++) {
      const u = x + span * (j / 3 - 0.5);
      box(u, 0.04, 0.401, 0.069, 2.8, 0.103, bronze, METAL);
      if (j === 1) box(u + 0.102, 0.87, 0.51, 0.031, 0.62, 0.053, edge, METAL);
    }
    for (const h of [0.12, 2.27, 2.76]) box(x, h, 0.4, span, 0.067, 0.105, bronze, METAL);
    box(x, 2.81, 0.94, w / 2, 0.079, 1.16, bronze, METAL);
    box(x, 3.7, 0.84, w / 2, 0.066, 1.41, edge, METAL);
    for (let i = 0; i < 3; i++) {
      const u = x + (span * (i - 1)) / 3;
      box(u, 2.35, 0.347, span / 3 - 0.11, 0.38, 0.021, 0x1b2429, METAL);
      box(u, 2.782, 1.18, 0.38, 0.043, 0.141, 0xcac8b9, METAL);
    }
  }
  box(w * 0.25, 2.9, 1.491, w * 0.5, 0.78, 0.071, 0xeeeeeb, METAL);
  sign('MANTIS', 3.41, 1.533, '#eeeeeb', '#191b1a', w * 0.25, 3.39, 0.46);
  sign('BARBER', 3.078, 1.533, '#eeeeeb', '#191b1a', w * 0.25, 1.42, 0.197);
  for (let i = 0; i < 3; i++) {
    const u = w * 0.25 + (span * (i - 1)) / 3;
    box(u, 1.24, 0.369, 0.94, 0.091, 0.024, 0xbbb8ad, METAL);
  }
  for (let i = 0; i < 13; i++) {
    const u = w * 0.75 + span * (i / 12 - 0.5);
    box(u, 0.16, 0.512, 0.022, 2.55, 0.028, 0x827d76, METAL);
  }
  for (const h of [0.24, 1.33, 2.61]) box(w * 0.75, h, 0.532, span, 0.036, 0.028, 0x827d76, METAL);
}

export function residentialBay(box, w) {
  const center = w * 0.45;
  for (const x of [center - 2.42, center + 2.42]) box(x, 5.91, 1.4, 0.14, 2.32, 0.41, edge, PLASTER);
  for (const y of [5.92, 8.05]) box(center, y, 1.403, 5, 0.126, 0.421, edge, PLASTER);
  for (let i = 0; i < 4; i++) {
    const x = center + (i - 1.5) * 1.19;
    const drop = [0.84, 0.32, 0.32, 1.21][i];
    box(x, 8.05 - drop, 1.44, 1.164, drop, 0.068, 0x8a847c, METAL);
    box(x, 8.05 - drop, 1.49, 1.176, 0.056, 0.05, bronze, METAL);
  }
  for (let i = 0; i < 5; i++) box(0.41 + (i * (w - 0.82)) / 4, 1.61, 1.51, 0.111, 3.7, 0.11, bronze, METAL);
  box(w / 2, 5.32, 1.44, w, 0.062, 0.41, bronze, METAL);
  box(w / 2, 1.24, 1.437, w, 0.55, 0.18, 0x4d4940, STONE);
}

// The Laika glazing sits behind a red vinyl band and a deep soffit in
// frame 1394730875792148. Stock, shelving and shutter drops are estimates.
// Keep the central cut entrance and its door sweep clear.
export function cornerDisplays(box, w, side) {
  const count = side ? 6 : 4;
  const pitch = (w - 0.24) / count;
  const offset = side ? 3.14 : 0.71;
  const bottom = side ? 1.63 : 1.36;
  const stock = [0x953529, 0x484e59, 0xc8944e, 0x81786c, 0x355858, 0x9e795e];
  for (let i = 0; i < count; i++) {
    const center = 0.12 + (i + 0.5) * pitch;
    for (let row = 0; row < 2; row++) {
      const y = bottom + 1.4 + row * 0.48;
      const n = Math.floor(pitch / 0.26);
      for (let k = 0; k < n; k++) {
        const u = center + ((0.5 + k - n * 0.5) * (pitch - 0.22)) / n;
        const tone = (k * 7 + i * 3 + row * 5) % stock.length;
        const size = (pitch - 0.29) / n;
        box(u, y, offset - 0.016, size, 0.24 + 0.025 * tone, 0.058, stock[tone], PLASTER);
        box(u, y + 0.075, offset + 0.019, size * 0.8, 0.065, 0.016, 0xa1967c, PLASTER);
      }
      box(center, y - 0.055, offset, pitch - 0.12, 0.056, 0.084, bronze, METAL);
    }
    box(center, bottom + 0.18, offset - 0.015, pitch - 0.21, 0.54, 0.07, 0x33302c, METAL);
    for (const u of [-1, 1])
      box(center + (u * (pitch - 0.18)) / 2, bottom, offset + 0.035, 0.028, 3.02, 0.125, edge, METAL);
  }
  const outer = side ? 3.45 : 2.13;
  box(w / 2, 4.58, (offset + outer) / 2, w, 0.07, outer - offset, 0x504b45, PLASTER);
  for (let i = 0; i < count; i++) {
    const u = 0.12 + (i + 0.5) * pitch;
    box(u, 4.55, outer - 0.18, 0.31, 0.042, 0.155, 0xd7cdb4, METAL);
  }
  // Make the shutter roll and tracks readable from the opposite curb.
  for (const u of side ? [2.2, 6, 9.6] : [w / 2]) {
    const span = side ? 1.53 : 2.28;
    const height = side && u === 6 ? 0.41 : 0.82;
    const d = side ? 0.79 : 0.86;
    box(u, 7.74 - height, d, span, height, 0.067, 0xbfb39f, METAL);
    for (let i = 0; i < height / 0.088; i++)
      box(u, 7.72 - 0.088 * i, d + 0.045, span, 0.018, 0.038, 0x797365, METAL);
    box(u, 7.75, d, span + 0.24, 0.13, 0.31, edge, PLASTER);
  }
}

// Apply shallow fittings to the existing Solano shop spans. Leave the
// entry bays clear and retain the survey's lettering and awning edges.
export function counterFront(box, w, kiosk) {
  const center = w * (kiosk ? 0.5 : 0.675);
  const span = kiosk ? w - 0.48 : w * 0.29;
  const d = kiosk ? 0.88 : 0.49;
  const trim = kiosk ? 0x4d392a : 0x28282a;
  const frame = kiosk ? 0xaf9166 : 0xbab4a6;
  for (const z of [0.32, 1.96, 2.13]) box(center, z, d, span, 0.055, 0.071, trim, METAL);
  const bays = kiosk ? 4 : 3;
  for (let i = 0; i < bays; i++) {
    const u = center + span * ((i + 0.5) / bays - 0.5);
    if (kiosk && i === 3) {
      box(u - (span / bays) * 0.4, 0.87, d + 0.061, 0.042, 0.48, 0.092, frame, METAL);
      continue;
    }
    const width = span / bays - 0.135;
    box(u, 0.1, d, width, 0.21, 0.15, trim, METAL);
    box(u, 0.63, d + 0.023, width, 0.06, 0.125, frame, METAL);
    box(u, 1.25, d + 0.023, width, 0.041, 0.123, trim, METAL);
    box(u, 1.25, d + 0.092, width, 0.018, 0.027, frame, METAL);
    for (const level of [0.69, 1.3]) {
      for (let j = 0; j < 5; j++) {
        const a = u + (j - 2) * width * 0.164;
        const height = 0.185 + 0.095 * Math.cos(i * 2 + j * 4 + level * 7);
        const shade = [0x674f37, 0x8a3927, 0xcdbd95, 0x4a5550, 0x353538][
          (i + 3 * j + (level > 1 ? 1 : 0)) % 5
        ];
        box(a, level, d, width * 0.123, height, 0.072, shade, METAL);
      }
    }
  }
}
