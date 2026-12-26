const { MeshoptSimplifier } = require('meshoptimizer');
const fs = require('node:fs');

MeshoptSimplifier.ready.then(() => {
  const { positions, indices, attributes, hair } = JSON.parse(fs.readFileSync(0, 'utf8'));
  const p = Float32Array.from(positions);
  const weights = [0.1, 0.1, 0.025, 0.025, 0.025, 0.05, 0.05, 0.05, 0.05];
  const lock = Uint8Array.from({ length: p.length / 3 }, (_, i) => Number(p[3 * i + 1] < 0.006));
  const levels = (hair ? [0.65, 0.35] : [0.405, 0.105]).map((ratio) => {
    const [result] = MeshoptSimplifier.simplifyWithAttributes(
      Uint32Array.from(indices),
      p,
      3,
      Float32Array.from(attributes),
      weights.length,
      weights,
      lock,
      3 * Math.floor((indices.length * ratio) / 3),
      1,
      ['Permissive', 'Prune']
    );
    return Array.from(result);
  });
  process.stdout.write(JSON.stringify(levels));
});
