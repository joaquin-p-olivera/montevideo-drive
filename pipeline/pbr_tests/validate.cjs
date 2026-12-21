const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const validator = require('gltf-validator');

async function check(root) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'facades.json')));
  const buildings = new Set(),
    walls = new Set();
  for (const tile of manifest.tiles) {
    for (const wall of tile.walls) {
      assert(!walls.has(wall.wallId));
      walls.add(wall.wallId);
      buildings.add(wall.buildingId);
    }
    if (!tile.walls.length) {
      assert.deepEqual(tile.lods, {});
      continue;
    }
    assert(tile.lods.near.triangles > tile.lods.far.triangles);
    for (const name of ['near', 'far']) {
      const info = tile.lods[name];
      const bytes = fs.readFileSync(path.join(root, info.path));
      assert.equal(info.bytes, bytes.length);
      assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), info.sha256);
      const { issues } = await validator.validateBytes(bytes);
      console.log(info.path, issues.numErrors, 'errors', issues.numWarnings, 'warnings');
      assert.equal(issues.numErrors + issues.numWarnings, 0, JSON.stringify(issues.messages.slice(0, 4)));
      const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
      const primitives = gltf.meshes[0].primitives;
      const ends = primitives.map(() => 0);
      assert.equal(info.primitives, primitives.length);
      for (const wall of tile.walls) {
        assert(wall.ranges[name].length > 0);
        for (const { primitive, firstTriangle, count } of wall.ranges[name]) {
          assert.equal(firstTriangle, ends[primitive]);
          assert(count > 0);
          ends[primitive] += count;
        }
      }
      primitives.forEach((p, i) => assert.equal(ends[i] * 3, gltf.accessors[p.indices].count));
      assert.equal(
        info.triangles,
        ends.reduce((a, b) => a + b)
      );
    }
  }
  console.log(buildings.size, 'buildings', walls.size, 'walls');
}
check(process.argv[2]).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
