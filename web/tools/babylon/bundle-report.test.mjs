import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

test('the audit measures each shipped Babylon entry and rejects missing or stale default Play', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'babylon-report-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('./bundle-report.mjs', import.meta.url));
  const run = () => spawnSync(process.execPath, [script, 'report.json'], { cwd, encoding: 'utf8' });
  const entryPoints = ['game', 'civilian-game', 'main', 'v3'].map((name) => 'src/babylon/' + name + '.js');
  mkdirSync(join(cwd, 'src/babylon'), { recursive: true });
  for (const entry of entryPoints)
    writeFileSync(join(cwd, entry), 'export const label = ' + JSON.stringify(entry));
  const options = {
    absWorkingDir: cwd,
    entryPoints,
    outdir: 'public/babylon',
    bundle: true,
    format: 'esm',
    target: 'es2022',
  };
  const raw = await build({ ...options, write: false });
  await build({ ...options, minify: true });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(readFileSync(join(cwd, 'report.json'), 'utf8'));
  assert.deepEqual(JSON.parse(result.stdout), report);
  const { entries, ...legacy } = report;
  assert.deepEqual(entries.map((item) => item.entry).sort(), [...entryPoints].sort());
  assert.deepEqual(
    legacy,
    entries.find((item) => item.entry === entryPoints[0])
  );
  for (const item of entries) {
    const path = join(cwd, item.entry.replace('src/', 'public/'));
    const bytes = readFileSync(path);
    assert.equal(item.rawBytes, raw.outputFiles.find((file) => file.path === path).contents.length);
    assert.equal(item.minifiedBytes, bytes.length);
    assert.equal(item.gzipBytes, gzipSync(bytes).length);
    assert.equal(item.threeBytes, 0);
  }
  const play = join(cwd, 'public/babylon/civilian-game.js');
  writeFileSync(play, 'stale');
  const stale = run();
  assert.notEqual(stale.status, 0);
  assert.match(stale.stderr, /Stale Babylon output: .*civilian-game\.js/);
  rmSync(play);
  const missing = run();
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /ENOENT.*civilian-game\.js/);

  // A dependency confined to the default entry must fail and still leave the CI artifact.
  mkdirSync(join(cwd, 'node_modules/three'), { recursive: true });
  writeFileSync(join(cwd, 'node_modules/three/index.js'), 'export const old = 1');
  writeFileSync(join(cwd, entryPoints[1]), "export { old } from 'three'");
  await build({ ...options, minify: true });
  const legacyRun = run();
  assert.notEqual(legacyRun.status, 0);
  assert.match(legacyRun.stderr, /Unexpected legacy dependency in src\/babylon\/civilian-game\.js/);
  const failed = JSON.parse(readFileSync(join(cwd, 'report.json'), 'utf8'));
  assert.equal(failed.threeBytes, 0);
  assert.ok(failed.entries.find((item) => item.entry === entryPoints[1]).threeBytes > 0);
});
