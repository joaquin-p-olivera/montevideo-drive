// Generate a close traffic body from the player curves. Preserve all trim,
// sharp creases, door seams and explicit wheel arch control points.
import { writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { Workshop } from './mesh.mjs';
import { fascia, wheel } from './finishes.mjs';
import { shell } from './shell.mjs';
import { CAR_TYPES } from '../../src/carmodels.js';
import { encodeVehicle } from './glb.mjs';

const segments = (n) => (Array.isArray(n) || n <= 4 ? n : 2 * Math.ceil(n / 4));
class NearbyBody extends Workshop {
  patch(key, color, u, v, out, sample) {
    return super.patch(key, color, segments(u), segments(v), out, sample);
  }

  oval(key, color, center, x, y, z, angle, n = 16) {
    return super.oval(key, color, center, x, y, z, angle, Math.max(6, segments(n)));
  }

  tube(key, color, r, points, n = 8) {
    super.tube(key, color, r, points, Math.min(4, n));
  }
}
for (const type of ['hatch', 'suv']) {
  const shop = new NearbyBody(true);
  const dims = CAR_TYPES[type];
  fascia(shop, type, shell(shop, type, dims));
  // The fleet supplies its own wheels. Keep a light standard wheel for
  // the standalone GLB reader and viewers, never a second set of hero rims.
  const running = new Workshop(false);
  wheel(running, type, dims.r);
  shop.parts.set('wheel', running.parts.get('wheel'));
  const model = shop.finish();
  const triangles = model.children.reduce(
    (n, m) => n + (m.name === 'wheel' ? 0 : m.geometry.index.count / 3),
    0
  );
  const data = gzipSync(new Uint8Array(encodeVehicle(model)), { level: 9 });
  console.log(type, triangles, 'body triangles', data.length, 'bytes');
  await writeFile('public/models/buceo/' + type + '-near.glb.gz', data);
}
