import assert from 'node:assert/strict';
import test from 'node:test';
import { CorridorMetrics } from '../src/corridor/metrics.mjs';

function sector(owner, overrides = {}) {
  return {
    owner,
    ready: true,
    groundReady: true,
    driveReady: true,
    downloadedFiles: 7,
    downloadedBytes: 5400,
    cancelled: 1,
    disposed: 2,
    pending: [],
    residentAndReservedBytes: 2048,
    memory: { peak: { bytes: 4096, unknownTextures: 0 } },
    ...overrides,
  };
}

test('intervals exclude pause resets, retain stalls and use nearest-rank p95', () => {
  const m = new CorridorMetrics(),
    s = sector('x-1_y7');
  m.sample(0, s);
  assert.equal(m.snapshot().owner, s.owner);
  for (const dt of [NaN, -1, Infinity]) m.sample(dt, s);
  for (let i = 0; i < 19; i++) m.sample(1 / 30, s);
  m.sample(0.31, s);
  m.sample(0, s);
  const a = m.snapshot();
  assert.equal(a.frames, 20);
  assert.equal(a.fps, 21.2);
  assert.equal(a.p95Ms, 33.3);
  assert.equal(a.maxMs, 310);
  assert.equal(a.stalls70, 1);
  m.sample(0.07, s);
  assert.equal(m.snapshot().p95Ms, 70);
  assert.equal(m.snapshot().stalls70, 2);
});

test('crossings keep their first-frame layer status, including return trips and holds', () => {
  const m = new CorridorMetrics(),
    a = sector('x-1_y7'),
    b = sector('x0_y7');
  m.sample(0, a);
  m.sample(0.02, a, { blocked: true });
  m.sample(0.03, a, { blocked: true });
  m.sample(0.04, { ...b, ready: false, driveReady: false });
  m.sample(0.05, b);
  m.sample(0.06, b, { blocked: true });
  m.sample(0.01, a);
  const r = m.snapshot();
  assert.equal(r.crossings, 2);
  assert.equal(r.readyCrossings, 1);
  assert.equal(r.groundReadyCrossings, 2);
  assert.equal(r.driveReadyCrossings, 1);
  assert.equal(r.blocks, 2);
  assert.equal(r.blockedMs, 110);
  assert.equal(r.owner, a.owner);
});

test('resource peaks and cumulative counters survive unloading without double counting', () => {
  const m = new CorridorMetrics();
  const busy = sector('x-2_y7', {
    pending: ['a', 'b'],
    residentAndReservedBytes: 8096,
    memory: { peak: { bytes: 16384, unknownTextures: 1 } },
  });
  m.sample(0.1, busy);
  m.sample(0.1, busy);
  m.sample(0.1, sector('x-1_y7', { disposed: 6 }));
  const r = m.snapshot();
  assert.equal(r.downloads, 7);
  assert.equal(r.downloadBytes, 5400);
  assert.equal(r.peakMemoryBytes, 16384);
  assert.equal(r.peakReservedBytes, 8096);
  assert.equal(r.peakUnknownTextures, 1);
  assert.equal(r.peakPending, 2);
  assert.equal(r.cancelled, 1);
  assert.equal(r.disposed, 6);
});

test('CSV checkpoints are cumulative, bounded and independent of reads', () => {
  const m = new CorridorMetrics(),
    s = sector('x0_y7');
  for (let i = 0; i < 300; i++) m.sample(1 / 30, s);
  const checkpoint = m.csv();
  assert.equal(checkpoint.split('\r\n').length, 2);
  assert.equal(m.csv(), checkpoint);
  m.sample(0.05, sector('x1_y7'));
  m.sample(0.05, s);
  m.sample(0.05, s);
  const rows = m
    .csv()
    .split('\r\n')
    .map((row) => row.split(','));
  assert.equal(rows.length, 5);
  for (const row of rows) assert.equal(row.length, rows[0].length);
  assert.deepEqual(
    rows.map((r) => r[rows[0].indexOf('cruces')]),
    ['cruces', '0', '1', '2', '2']
  );
  for (let i = 0; i < 1000; i++) m.sample(0.04, sector('x' + i + '_y7'));
  assert.equal(m.csv().split('\r\n').length, 721);
  assert.equal(m.snapshot().crossings, 1001);
  m.reset();
  assert.deepEqual(m.snapshot(), new CorridorMetrics().snapshot());
});

test('R excludes previous downloads, cancellations and historical allocation peaks', () => {
  const m = new CorridorMetrics();
  const s = sector('x-26_y0', {
    memory: { bytes: 1024, unknownTextures: 0, peak: { bytes: 4096, unknownTextures: 1 } },
  });
  m.sample(0.03, s);
  assert.equal(m.snapshot().peakMemoryBytes, 4096);
  m.reset(s);
  m.sample(0, s);
  m.sample(0.03, { ...s, downloadedFiles: 10, downloadedBytes: 8500, cancelled: 3, disposed: 8 });
  const a = m.snapshot();
  assert.equal(a.downloads, 3);
  assert.equal(a.downloadBytes, 3100);
  assert.equal(a.cancelled, 2);
  assert.equal(a.disposed, 6);
  assert.equal(a.memoryBytes, 1024);
  assert.equal(a.peakMemoryBytes, 1024);
  assert.equal(a.peakUnknownTextures, 0);
});

test('per-pass averages use measured frames and no zero or stale GPU substitutes', () => {
  const m = new CorridorMetrics(),
    s = sector('x-22_y1');
  const profile = { width: 800, height: 400, cpuMs: 6, cpu: { ao: 2, color: 3 }, triangles: 400, draws: 4 };
  m.sample(0.03, s, { profile });
  assert.equal(m.snapshot().gpuMs, null);
  m.sample(0.03, s, { profile: { ...profile, gpuMs: 10, gpu: { ao: 3, color: 5, reflections: 2 } } });
  m.sample(0.03, s, { profile: { ...profile, gpuMs: 14, gpu: { ao: 4, color: 10 } } });
  m.sample(0.03, s, { profile: { ...profile, cpuMs: 8, cpu: { color: 4 } } });
  const a = m.snapshot();
  assert.equal(a.cpuSamples, 4);
  assert.equal(a.cpuMs, 6.5);
  assert.equal(a.cpuAoMs, 1.5);
  assert.equal(a.gpuSamples, 2);
  assert.equal(a.gpuMs, 12);
  assert.equal(a.gpuColorMs, 7.5);
  assert.equal(a.gpuReflectionsMs, 1);
  assert.equal(a.gpuBloomMs, null);
  assert.equal(a.triangles, 400);
  assert.equal(a.draws, 4);
});

test('CSV keeps both sectors of a stall, nearest layer event and experiment settings', () => {
  const m = new CorridorMetrics(),
    s = sector('x-22_y1');
  const profile = { cpuMs: 9, width: 1200, height: 650 };
  m.sample(0.03, s, { stage: 'S17', effects: 'grade+aa', lap: 1, profile, fixed: false, endurance: true });
  m.sample(0.25, sector('x-23_y1'), {
    progress: 264.55,
    profile: {
      ...profile,
      cpuMs: 6,
      timings: { decode: { max: 12, key: 'x-24_y1/terrain' }, mount: { max: 13, key: 'x-23_y1/props' } },
    },
  });
  m.sample(0.072, s, { profile });
  m.sample(0.03, s, { lap: 2, reverse: true, profile });
  m.sample(0.03, s, { profile: { ...profile, width: 1000 } });
  const a = m.snapshot();
  assert.equal(a.maxSector, 'x-22_y1');
  assert.equal(a.maxEndSector, 'x-23_y1');
  assert.equal(a.maxAt, 0.28);
  assert.equal(a.peakDecodeMs, 12);
  assert.equal(a.peakMountMs, 13);
  assert.equal(a.phaseMs, null);
  const [columns, ...rows] = m
    .csv()
    .split('\r\n')
    .map((r) => r.split(','));
  assert.equal(rows.length, 4);
  const item = (i, key) => rows[i][columns.indexOf(key)];
  assert.equal(item(0, 'etapa'), 'S17');
  assert.equal(item(0, 'resolucion_fija'), '0');
  assert.equal(item(0, 'prueba_15_min'), '1');
  assert.equal(item(0, 'efectos_omitidos_o_all'), 'grade+aa');
  assert.equal(item(0, 'intervalo_ms'), '250');
  assert.equal(item(0, 'sector_anterior'), 'x-22_y1');
  assert.equal(item(0, 'sector'), 'x-23_y1');
  assert.equal(item(0, 'cpu_anterior_ms'), '9');
  assert.equal(item(0, 'fase_mayor_intervalo'), 'mount');
  assert.equal(item(0, 'capa_mayor_intervalo'), 'x-23_y1/props');
  assert.equal(item(0, 'gpu_media_ms'), '');
  assert.equal(item(1, 'intervalo_ms'), '72');
  assert.equal(item(2, 'vuelta'), '2');
  assert.equal(item(2, 'regreso'), '1');
  assert.equal(item(3, 'ancho_px'), '1000');
  assert.equal(item(3, 'alto_px'), '650');
});
