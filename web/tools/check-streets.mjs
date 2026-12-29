import { trafficKernel } from '../src/traffic-kernel.mjs';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { streetRules, allowsTravel, orientParked, blocksBusStop } from '../src/street-rules.js';
import { buildGraph, Traffic } from '../src/traffic.js';
const { network, cars, stops } = JSON.parse(
  await readFile(new URL('../public/assets/props.json', import.meta.url))
);
const rows = network.map(streetRules);
const expected = new Map([
  ['AV GRAL RIVERA', 45],
  ['AV MCAL FRANCISCO SOLANO LOPEZ', 45],
  ['RBLA REPUBLICA DE CHILE', 60],
  ['BV JOSE BATLLE Y ORDOÑEZ', 60],
]);
for (const [name, speed] of expected) {
  assert.ok(rows.some((r) => r.name === name && r.speedKmh === speed && r.speedSource === 'street'));
}
assert.equal(streetRules({ name: 'VERDI' }).speedKmh, 45);
assert.equal(streetRules({ name: 'RBLA REPUBLICA DE CHILE', speed_kmh: 45 }).speedKmh, 45);
for (const [direction, a, b] of [
  ['both', true, true],
  ['forward', true, false],
  ['reverse', false, true],
  [undefined, null, null],
]) {
  const rules = streetRules({ direction, two_way: false });
  assert.equal(allowsTravel(rules, true), a);
  assert.equal(allowsTravel(rules, false), b);
}
console.log(rows.filter((r) => r.name).length, 'named segments of', network.length);
const graph = buildGraph(network);
assert.ok(graph.routes.length > 0);
const simulator = { graph, kernel: trafficKernel(graph), rnd: () => 0.4 };
for (const { edge, forward } of graph.routes) {
  const car = { edge, forward };
  for (let i = 0; i < 20; i++) {
    assert.notEqual(allowsTravel(car.edge.rules, car.forward), false);
    Traffic.prototype.nextEdge.call(simulator, car);
  }
}
const solano = graph.edges.find(
  (e) => e.rules.name?.endsWith('SOLANO LOPEZ') && Math.hypot(e.a.x + 98, e.a.y - 202) < 3 && e.b.y < 150
);
assert.equal(solano.rules.direction, 'both');
assert.ok(solano.lane > 1.5);
assert.ok(graph.routes.some((o) => o.edge === solano && !o.forward));
assert.ok(graph.routes.some((o) => o.edge === solano && o.forward));
const link = {
  pts: [
    [0, 0],
    [20, 0],
  ],
  width: 8,
  major: true,
  two_way: true,
};
const curb = [
  [10, 3, 0, 0],
  [10, -3, 0, 0],
  [5, 3, 0, Math.PI / 2],
];
assert.deepEqual(orientParked(curb, [link]), curb);
assert.deepEqual(
  orientParked(curb, [{ ...link, direction: 'both' }]).map((c) => c[3]),
  [Math.PI, 0, Math.PI / 2]
);
assert.deepEqual(
  orientParked(curb, [{ ...link, direction: 'reverse' }]).map((c) => c[3]),
  [Math.PI, Math.PI, Math.PI / 2]
);
assert.equal(buildGraph([{ ...link, direction: 'forward' }]).routes.length, 0);
const result = orientParked(cars, network);
assert.deepEqual(orientParked(result, network), result);
console.log(
  graph.routes.length,
  'routes;',
  result.filter((c, i) => c !== cars[i]).length,
  'parked cars reoriented'
);
const stop = [[0, 0, 0, Math.PI / 2]];
assert.ok(blocksBusStop([0, 3, 0, 0], stop));
assert.ok(blocksBusStop([7, 3, 0, Math.PI], stop));
for (const c of [
  [0, -3, 0, 0],
  [0, 7, 0, 0],
  [9, 3, 0, 0],
  [0, 3, 0, Math.PI / 2],
])
  assert.ok(!blocksBusStop(c, stop));
const conflicts = result.filter((c) => blocksBusStop(c, stops));
assert.equal(conflicts.length, 10);
assert.ok(conflicts.some(([x, y]) => x === 149.45 && y === 351.14));
assert.ok(!conflicts.some(([x, y]) => x === 247.93 && y === 284.85));
