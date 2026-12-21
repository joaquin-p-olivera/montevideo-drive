import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { validateCuts } from '../src/panels.js';

export async function panelData(city, details, manual) {
  const bytes = gunzipSync(await readFile(new URL('../public/assets/panels.bin', import.meta.url)));
  const end = 20 + bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.toString('utf8', 20, end));
  const panels = doc.extras.panels;
  const { walls, doors } = validateCuts(city, details, panels, manual);
  return { doc, panels, walls, doors, bin: bytes.subarray(end + 8) };
}
