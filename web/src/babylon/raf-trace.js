// Play only. Keep raw timestamps in memory and export relative times on demand.
const capacity = 2400;
const columns = [
  'segment',
  'rafMs',
  'rafDeltaMs',
  'entryMs',
  'deadlineMs',
  'entryMinusDeadlineMs',
  'cap',
  'accepted',
  'frame',
  'dtMs',
  'carTicks',
  'mode',
  'busStepsEstimate',
];

export function rafTrace(limiter, car, clock = performance) {
  const width = columns.length;
  const data = new Float64Array(capacity * width);
  let count = 0,
    admitted = 0,
    segment = 0,
    frames = 0,
    origin,
    previous,
    pending = -1,
    ticks = 0;

  // Count actual positive player-car substeps, including accumulator carry.
  // Only the opted-in instance is observed. Placement updates have dt=0.
  const update = car.update;
  car.update = function (dt, input) {
    if (pending >= 0 && dt > 0) ticks++;
    return update.call(this, dt, input);
  };

  return {
    reset() {
      limiter.reset();
      previous = undefined;
      segment++;
    },
    ready(now, cap) {
      const entry = clock.now();
      const due = cap ? limiter.deadline() : undefined;
      const accepted = limiter.ready(now, cap);
      origin ??= now;
      const i = (count++ % capacity) * width;
      data[i] = segment;
      data[i + 1] = now - origin;
      data[i + 2] = previous === undefined ? NaN : now - previous;
      data[i + 3] = entry - origin;
      data[i + 4] = due === undefined ? NaN : due - origin;
      data[i + 5] = due === undefined ? NaN : entry - due;
      data[i + 6] = cap;
      data[i + 7] = Number(accepted);
      data.fill(NaN, i + 8, i + width);
      previous = now;
      if (accepted) admitted++;
      pending = accepted ? i : -1;
      ticks = 0;
      return accepted;
    },
    finish(dt, mode) {
      if (pending < 0) return;
      data[pending + 8] = frames++;
      data[pending + 9] = dt * 1000;
      data[pending + 10] = ticks;
      data[pending + 11] =
        mode === 'drive' ? 1 : mode === 'bus' ? 2 : mode === 'walk' ? 3 : mode === 'drone' ? 4 : 0;
      if (mode === 'bus') data[pending + 12] = Math.ceil(dt * 120);
      pending = -1;
    },
    report() {
      const first = Math.max(0, count - capacity);
      const rows = [];
      for (let j = first; j < count; j++) {
        const i = (j % capacity) * width;
        const row = [];
        for (let k = i; k < i + width; k++)
          row.push(Number.isFinite(data[k]) ? Math.round(data[k] * 1000) / 1000 : null);
        rows.push(row);
      }
      return {
        version: 1,
        capacity,
        callbacks: count,
        admitted,
        filtered: count - admitted,
        firstCallback: first,
        endExclusive: count,
        columns,
        rows,
        modes: ['other', 'drive', 'bus', 'walk', 'drone'],
        scope:
          'Active Play RAF callbacks before limiting. Zero-based range [firstCallback,endExclusive). Times relative to first RAF. Segment changes reset delta and deadline.',
        timing:
          'entryMs is performance.now() before limiting. Positive entryMinusDeadlineMs means late vs cap, even if RAF timestamp was early. Target period 1000/cap ms. Null deadline on reset or uncapped. Gaps alone cannot prove a dropped display frame.',
        decision:
          'accepted=1 admits a draw, not proof of scanout. frame is the zero-based session sample. Null frame means filtered or unfinished.',
        physics:
          'dtMs is the simulation delta after clamping. carTicks counts player car updates at 60 Hz only, excluding bus, foot and drone. busStepsEstimate is inferred from bus mode and ceil(dt * 120), not a measured counter.',
      };
    },
  };
}
