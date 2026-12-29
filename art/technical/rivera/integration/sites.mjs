import { blockStops } from '../../../../web/src/rivera-lab/stop-sites.js';
import { URL } from 'node:url';
import process from 'node:process';
// Exercise the same static placement functions as rivera-block.test.mjs.
import { readFile } from 'node:fs/promises';
import { Ground, loadCity } from '../../../../web/src/data.js';
import { solanoDetails } from '../../../../web/src/solano.js';
import { TrafficLights } from '../../../../web/src/traffic.js';
import { pruneTrees } from '../../../../web/src/prop-instances.js';
import { blockAssets } from '../../../../web/src/rivera-lab/block-assets.js';
import { blockContainers, blockTrees } from '../../../../web/src/babylon/rivera-block.js';

const assets = new URL('../../../../web/public/assets/', import.meta.url);
globalThis.fetch = async (path) => new globalThis.Response(await readFile(new URL(path)));
globalThis.console.log = globalThis.console.error;
globalThis.console.info = globalThis.console.error;
globalThis.console.debug = globalThis.console.error;
const city = await loadCity(assets.href.slice(0, -1));
const ground = new Ground(city);
const props = JSON.parse(await readFile(new URL('props.json', assets)));
globalThis.Path2D = class {};
globalThis.document = {
  createElementNS: () => ({ addEventListener() {} }),
  createElement: () => ({
    getContext: () =>
      new Proxy(
        {},
        { get: (_, key) => (key === 'measureText' ? (text) => ({ width: text.length * 48 }) : () => {}) }
      ),
  }),
};
const sites = [];
const shop = { tenant: 'coffee', room: 'cafe' };
solanoDetails(city, ground, undefined, undefined, true, true, true, shop, sites);
const lights = new TrafficLights(props.lights, city.arrays, ground);
blockTrees(pruneTrees(props.trees, lights.items), sites);
blockStops(props.stops, sites);
blockContainers(props.containers, sites);
process.stdout.write(JSON.stringify({ blockAssets, sites, shop }));
