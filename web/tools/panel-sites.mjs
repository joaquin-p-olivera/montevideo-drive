// Supply the PE adapter with the exact same exclusions as the coverage map.
import { readFile } from 'node:fs/promises';
import { decodeCity } from '../src/data.js';
import { matchedElevations } from '../src/solano.js';
import { ramblaCorner } from '../src/rambla-corner.js';

const read = (path) => readFile(new URL('../public/assets/' + path, import.meta.url), 'utf8');
const city = decodeCity(JSON.parse(await read('city.json')), await read('city.b64.txt'));
const manual = new Set(matchedElevations(city).rows.map((row) => row[0]));
if (ramblaCorner(city)) manual.add(1008);
console.log(JSON.stringify([...manual]));
