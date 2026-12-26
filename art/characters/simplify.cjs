const { MeshoptSimplifier } = require('meshoptimizer');
const fs = require('node:fs');
MeshoptSimplifier.ready.then(() => {
  const { positions, triangles, attributes, target } = JSON.parse(fs.readFileSync(0, 'utf8'));
  const lock = Uint8Array.from({ length: positions.length / 3 }, (_, i) =>
    Number(positions[3 * i + 1] === 0 || positions[3 * i + 1] > 1.764)
  );
  const [indices] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(triangles),
    new Float32Array(positions),
    3,
    new Float32Array(attributes),
    5,
    [0.12, 0.12, 0.02, 0.02, 0.02],
    lock,
    target * 3,
    1,
    ['Permissive', 'Prune']
  );
  process.stdout.write(JSON.stringify(Array.from(indices)));
});
