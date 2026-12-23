import { encodeVehicle } from './glb.mjs';
// Run from web/ with Node 22+. Authoring is offline, never part of startup.
import { writeFile, mkdir } from 'node:fs/promises';
import { CAR_TYPES } from '../../src/carmodels.js';
import { Workshop } from './mesh.mjs';
import { shell } from './shell.mjs';
import { fascia, wheel } from './finishes.mjs';

const dir = process.argv[2] || 'public/models/buceo';
await mkdir(dir, { recursive: true });
// Only playable models use a second high-detail asset.
const playable = ['hatch', 'sedan', 'suv', 'van'];
for (const type of [...playable, 'pickup', 'wagon'])
  for (const detail of ['street', 'player']) {
    if (detail === 'player' && !playable.includes(type)) continue;
    const shop = new Workshop(detail === 'player'),
      t = CAR_TYPES[type];
    fascia(shop, type, shell(shop, type, t));
    wheel(shop, type, t.r);
    const model = shop.finish();
    const counts = Object.fromEntries(model.children.map((m) => [m.name, m.geometry.index.count / 3]));
    const count = Object.values(counts).reduce((n, i) => n + i, counts.wheel * 3);
    const data = encodeVehicle(model);
    console.log(type, detail, count, data.byteLength, JSON.stringify(counts));
    await writeFile(dir + '/' + type + '-' + detail + '.glb', new Uint8Array(data));
  }
