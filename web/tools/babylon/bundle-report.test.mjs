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

test('external static and dynamic Three.js imports are visible even with zero bundled bytes', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'babylon-external-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('./bundle-report.mjs', import.meta.url));
  const entryPoints = ['game', 'civilian-game', 'main', 'v3'].map((name) => 'src/babylon/' + name + '.js');
  mkdirSync(join(cwd, 'src/babylon'), { recursive: true });
  for (const entry of entryPoints) writeFileSync(join(cwd, entry), 'export const active = true');
  async function audit(urls, dynamic) {
    const source = urls.map((url, i) =>
      dynamic
        ? `export const load${i} = () => import(${JSON.stringify(url)});`
        : `import ${JSON.stringify(url)};`
    );
    writeFileSync(join(cwd, entryPoints[1]), source.join('\n'));
    await build({
      absWorkingDir: cwd,
      entryPoints,
      outdir: 'public/babylon',
      bundle: true,
      format: 'esm',
      target: 'es2022',
      minify: true,
    });
    return spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
  }
  for (const dynamic of [false, true]) {
    const kind = dynamic ? 'dynamic' : 'static';
    await t.test(kind + ' unrelated paths and scoped packages', async () => {
      const clean = await audit(
        [
          'https://three.invalid/other.js?next=/three/build/three.module.js',
          'https://cdn.invalid/npm/three-tools@1.2.3',
          'https://cdn.invalid/three/helpers.js',
          'https://cdn.invalid/npm/@studio/three@1.0.0',
          'https://cdn.invalid/npm/@studio/three.js',
          'https://cdn.invalid/npm/@studio/three@1/build/three.module.js',
          'https://cdn.invalid/three@1/webgpu-helper',
          'https://cdn.invalid/other/es2022/three.mjs',
        ],
        dynamic
      );
      assert.equal(clean.status, 0, clean.stderr);
    });
    for (const url of [
      'https://example.invalid/three/build/three.module.js?token=private',
      'https://cdn.invalid/npm/three@0.170.0/+esm',
      'https://esm.invalid/three',
      '//cdn.invalid/three@0.170.0/examples/jsm/loaders/GLTFLoader.js',
      'https://esm.invalid/three@0.170.0/webgpu',
      'https://esm.invalid/three@0.170.0/tsl',
      'https://esm.invalid/three@0.170.0/es2022/three.mjs',
      'https://cdn.invalid/three.module.min.js',
    ]) {
      await t.test(kind + ' ' + new URL(url, 'https://example.invalid').pathname, async () => {
        const result = await audit([url], dynamic);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /Unexpected legacy dependency in src\/babylon\/civilian-game\.js/);
        assert.doesNotMatch(result.stdout + result.stderr, /token=private/);
        const entry = JSON.parse(result.stdout).entries.find((item) => item.entry === entryPoints[1]);
        assert.equal(entry.threeBytes, 0);
        assert.equal(entry.externalThreeImports, 1);
      });
    }
  }
});
