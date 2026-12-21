import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionReport } from '../src/session-report.mjs';

test('15 active minutes at 30 FPS, blank CPU readings if F3 was closed', () => {
  const report = new SessionReport();
  for (let minute = 0; minute < 16; minute++) {
    report.sample(0, 1, 999, 30);
    for (let i = 0; i < 1800; i++) {
      report.sample(1 / 30, i ? 1138 : 1281, minute === 1 ? undefined : i ? 0 : 3, 30);
    }
  }
  assert.equal(report.rows.length, 15);
  assert.deepEqual(report.rows[0], [1, 30, '30.00', '33.3', '33.3', 1138, 1281, '3.0']);
  assert.equal(report.rows[1].at(-1), '');
  assert.equal(report.rows[14].at(-1), '3.0');
  assert.equal(report.intervals.length, 0);
});

test('a stall is kept in the maximum without replacing p95 or leaking into the next minute', () => {
  const report = new SessionReport();
  for (let i = 0; i < 1775; i++) report.sample(1 / 30, 1281, 2, 0);
  report.sample(0.85, 1138, 847.3, 0);
  assert.deepEqual(report.rows[0].slice(3), ['33.3', '850.0', 1138, 1281, '847.3']);
  for (let i = 0; i < 3600; i++) report.sample(1 / 60, 840, 1.3, 0);
  assert.deepEqual(report.rows[1].slice(3), ['16.7', '16.7', 840, 840, '1.3']);
});
