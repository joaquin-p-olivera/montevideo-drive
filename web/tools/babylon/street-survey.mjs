// Match Play's terrain repairs, vegetation pruning and reviewed sign inventory.
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { containerSites } from '../../src/rivera-lab/container-sites.js';
import { decodeCity, Ground } from '../../src/data.js';
import { roadSampler } from '../../src/wheel-contact.js';
import { gradeVerge, riveraPalms, solanoDetails } from '../../src/solano.js';
import { flattenSetbacks } from '../../src/ground-repair.js';
import { TrafficLights } from '../../src/traffic.js';
import { pruneTrees } from '../../src/prop-instances.js';
import { resolveSigns } from '../../src/road-signs.js';
import { fitStreetProps, fitSupports, streetSigns } from '../../src/rivera-lab/support-sites.js';

export async function streetSurvey(corrected = true) {
  const file = (name) => readFile(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(await file('city.json')), await file('city.b64.txt'));
  const props = JSON.parse(await file('props.json'));
  props.containers = containerSites(props.containers);
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  const sites = [],
    shop = { tenant: 'coffee', room: 'cafe' };
  // Only the procedural sign textures need a canvas in the offline probe.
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
  const details = solanoDetails(city, ground, undefined, undefined, false, false, false, shop, sites, true);
  flattenSetbacks(city, ground);
  gradeVerge(details, ground);
  ground.sidewalkAt = roadSampler({ road_pos: city.arrays.sidewalk_pos, road_idx: city.arrays.sidewalk_idx });
  const signals = new TrafficLights(props.lights, city.arrays, ground);

  const trees = pruneTrees(props.trees, signals.items);
  const palms = riveraPalms(details, ground, props.palms);
  if (corrected) fitStreetProps(props);
  return {
    city,
    props,
    ground,
    details,
    signals,
    sites,
    shop,
    stands: corrected ? fitSupports('tree', trees) : trees,
    palms: corrected ? fitSupports('palm', palms) : palms,
    signs: corrected ? streetSigns(props.furniture) : resolveSigns(props.furniture),
  };
}
