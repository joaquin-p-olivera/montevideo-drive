import assert from 'node:assert/strict';
import test from 'node:test';
import { trends } from '../public/s18-trends.mjs';

function fixture() {
  const minutes = Array.from({ length: 15 }, () => ({ fps: 30, frameMs: { max: 34, p95: 33.4 } }));
  return {
    minutes,
    initial: { sectorErrors: 0, sectorPending: 2 },
    final: { sectorErrors: 0, sectorPending: 0 },
    samples: minutes.map((_, i) => ({
      elapsedMs: i * 60000,
      jsHeapBytes: null,
      residentBytes: 10 * 1024 * 1024,
      pending: 0,
      errors: 0,
    })),
    pacing: { over50: 0, over100: 0 },
  };
}

test('Rivera trends preserve the report and distinguish missing memory from zero', () => {
  const r = fixture();
  const original = structuredClone(r);
  const lines = trends(r).join('\n');
  assert.match(lines, /Memoria JS · Faltan/);
  assert.match(lines, /10,0 → 10,0 MiB/);
  assert.match(lines, /Sin pausas/);
  assert.doesNotMatch(lines, /Revisar|más lento/);
  assert.deepEqual(r, original);
});

test('Rivera trends flag late p95 drift and locate a 70 ms hitch without inventing a count', () => {
  const r = fixture();
  r.minutes[4].frameMs.max = 70;
  r.minutes[7].frameMs.max = 101;
  r.pacing = { over50: 3, over100: 1 };
  for (const m of r.minutes.slice(-3)) m.frameMs = { p95: 40, max: 48 };
  const lines = trends(r).join('\n');
  assert.match(lines, /más lento/);
  assert.match(lines, /minutos 5, 8\./);
  assert.match(lines, /3 \(incluye 1/);
});

test('Rivera trends keep cumulative errors separate from pending work', () => {
  const r = fixture();
  for (const sample of r.samples) sample.errors = 1;
  r.final = { sectorErrors: 1, sectorPending: 1 };
  const lines = trends(r).join('\n');
  assert.match(lines, /1 error.*cierre 1 .*máximo 2/);
  assert.match(lines, /Revisar la carga/);
  delete r.samples[3].pending;
  assert.match(trends(r).join('\n'), /Faltan contadores/);
});

test('Rivera trends use per-minute medians and report observed memory spikes separately', () => {
  const r = fixture();
  for (const [i, sample] of r.samples.entries()) sample.jsHeapBytes = (i < 12 ? 100 : 110) * 1024 * 1024;
  for (let i = 0; i < 10; i++)
    r.samples.push({ ...r.samples.at(-1), elapsedMs: 900001, jsHeapBytes: 500 * 1024 * 1024 });
  const lines = trends(r).join('\n');
  assert.match(lines, /100,0 → 110,0 MiB, pico observado de 500,0 MiB. Revisar/);
});
