// Pipe batches of vertex count, index count, target count, float XYZ and uint32 indices.
const { MeshoptSimplifier: s } = require('meshoptimizer'),
  fs = require('fs');
s.ready.then(() => {
  const b = fs.readFileSync(0);
  let k = 0;
  const out = [];
  while (k < b.length) {
    const [n, m, t] = new Uint32Array(b.buffer, b.byteOffset + k, 3);
    k += 12;
    const p = new Float32Array(b.buffer, b.byteOffset + k, n * 3);
    k += 12 * n;
    const indices = new Uint32Array(b.buffer, b.byteOffset + k, m);
    k += 4 * m;
    const f = t < m ? s.simplify(indices, p, 3, t, 0.035, ['Prune'])[0] : indices;
    out.push(Buffer.from(Uint32Array.of(f.length).buffer), Buffer.from(f.buffer, f.byteOffset, f.byteLength));
  }
  fs.writeFileSync(1, Buffer.concat(out));
});
