// Report proximity to surveyed anchors. A nearest neighbour is not a replacement ID.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fitStreetProps, fitSupports } from '../../src/rivera-lab/support-sites.js';
import { pruneTrees } from '../../src/prop-instances.js';
import { blockTrees, blockContainers } from '../../src/babylon/rivera-block.js';
import { containerSites } from '../../src/rivera-lab/container-sites.js';
import { streetObstacles } from '../../src/rivera-lab/street-obstacles.js';
import { supportObstacles } from '../../src/rivera-lab/supports.js';
import { readRiveraCatalog, readRiveraGroup, checkedBytes } from '../../src/world/rivera-inspection.mjs';

const folder = process.argv[2];
const response = async (name) => new Response(await readFile(join(folder, name)));
const catalog = await readRiveraCatalog(await response('world.json'));
const group = await readRiveraGroup(await response('selection/selection.json'), catalog);
const props = JSON.parse(await readFile(new URL('../../public/assets/props.json', import.meta.url)));
props.containers = containerSites(props.containers);
fitStreetProps(props);
// Signal clearance changes the crown, not the trunk's XY. Compare anchors only.
const stands = fitSupports('tree', pruneTrees(props.trees));
const bodies = [...streetObstacles(props), ...supportObstacles(props, stands, props.palms, [])];
const sites = [];
blockTrees(stands, sites);
blockContainers(props.containers, sites);
const anchors = [],
  buildings = [];
for (const member of group.members) {
  const bytes = Buffer.from(await checkedBytes(await response('selection/' + member.path), member));
  const doc = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  const east = member.origin[0] - 580350,
    north = member.origin[1] - 6137950;
  for (const node of doc.nodes) {
    if (member.name.endsWith('/fallbackBuildings')) {
      const bounds = doc.meshes[node.mesh].primitives.map((p) => doc.accessors[p.attributes.POSITION]);
      buildings.push({
        id: node.name,
        south: north - Math.max(...bounds.map((a) => a.max[2])),
        north: north - Math.min(...bounds.map((a) => a.min[2])),
      });
      continue;
    }
    const x = east + node.translation[0],
      y = north - node.translation[2],
      kind = node.extras.prototype;
    const distance = Math.hypot(x + 94, Math.max(188.5 - y, 0, y - 212));
    const gap = (b) => Math.hypot(b.x - x, b.y - y);
    const nearest = bodies.filter((b) => b.model === kind).sort((a, b) => gap(a) - gap(b))[0];
    anchors.push({
      id: node.name,
      x,
      y,
      kind,
      distance,
      nearestBodyMeters: nearest && gap(nearest),
      kit: sites.find((g) => gap(g) < 0.025)?.model,
    });
  }
}
const strip = anchors.filter((p) => Math.abs(p.x + 94) <= 40 && p.y >= 188.5 && p.y <= 212);
assert.equal(anchors.length, 486);
assert.equal(strip.length, 5);
assert.equal(buildings.length, 2);
assert.ok(buildings.every((b) => b.north < 188.5));
assert.ok(anchors.every((p) => p.distance > 0));
console.log(
  JSON.stringify(
    { anchors: anchors.length, minToSeam: Math.min(...anchors.map((p) => p.distance)), strip, buildings },
    null,
    2
  )
);
