// Input is a validated 15-minute Rivera report. Window comparisons are hints,
// separate from the benchmark's per-minute and whole-run pass criteria.
const mib = 1024 * 1024;
const format = (value) => value.toFixed(1).replace('.', ',');
function median(values) {
  values.sort((a, b) => a - b);
  const i = Math.floor(values.length / 2);
  return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2;
}

function memory(samples, key, label, threshold) {
  // Weight each minute equally even if the frame rate changes. A null
  // performance.memory reading must not look like a zero-byte allocation.
  const buckets = Array.from({ length: 15 }, () => []);
  let peak = 0;
  for (const sample of samples) {
    const value = sample[key];
    if (!Number.isFinite(value) || value < 0 || !Number.isFinite(sample.elapsedMs) || sample.elapsedMs < 0)
      continue;
    const bytes = value / mib;
    buckets[Math.min(14, Math.floor(sample.elapsedMs / 60000))].push(bytes);
    peak = Math.max(peak, bytes);
  }
  const windows = [buckets.slice(0, 3), buckets.slice(-3)];
  if (windows.some((group) => group.some((bucket) => !bucket.length)))
    return label + ' · Faltan muestras para comparar ambos extremos.';
  const [early, late] = windows.map((group) => median(group.map(median)));
  const alert = late - early >= threshold && 10 * late >= 11 * early;
  return (
    label +
    ' · ' +
    format(early) +
    ' → ' +
    format(late) +
    ' MiB, pico observado de ' +
    format(peak) +
    ' MiB.' +
    (alert ? ' Revisar el aumento en otra pasada.' : '')
  );
}

export function trends(run) {
  const { minutes, samples, pacing, final, initial } = run;
  const [first, last] = [minutes.slice(0, 3), minutes.slice(-3)].map((group) => ({
    fps: median(group.map((m) => m.fps)),
    p95: median(group.map((m) => m.frameMs.p95)),
  }));
  const slower = first.fps - last.fps >= 0.5 || last.p95 - first.p95 >= 2;
  const slowMinutes = minutes.flatMap((m, i) => (m.frameMs.max >= 70 ? [i + 1] : []));
  // Network errors are cumulative. Pending is a gauge. Neither should be summed.
  let errors = initial.sectorErrors;
  let pending = initial.sectorPending;
  for (const s of samples) {
    errors = Math.max(errors, s.errors);
    pending = Math.max(pending, s.pending);
  }
  errors = Math.max(errors, final.sectorErrors);
  pending = Math.max(pending, final.sectorPending);
  const network =
    Number.isFinite(errors) && Number.isFinite(pending)
      ? 'Carga de sectores · ' +
        errors +
        (errors === 1 ? ' error' : ' errores') +
        '. Pendientes al cierre ' +
        final.sectorPending +
        ' (máximo ' +
        pending +
        ').' +
        (errors || final.sectorPending ? ' Revisar la carga.' : '')
      : 'Carga de sectores · Faltan contadores para evaluar la carga.';
  return [
    'Medianas de los minutos 1–3 y 13–15 · ' +
      format(first.fps) +
      ' → ' +
      format(last.fps) +
      ' FPS y p95 de ' +
      format(first.p95) +
      ' → ' +
      format(last.p95) +
      ' ms.' +
      (slower ? ' El tramo final fue más lento.' : ''),
    'Cuadros de más de 50 ms · ' +
      pacing.over50 +
      ' (incluye ' +
      pacing.over100 +
      ' de más de 100 ms). ' +
      (slowMinutes.length
        ? 'Intervalos ≥70 ms en minutos ' + slowMinutes.join(', ') + '.'
        : 'Sin pausas de 70 ms o más.'),
    network,
    memory(samples, 'residentBytes', 'Sectores residentes', 1),
    memory(samples, 'jsHeapBytes', 'Memoria JS', 8),
  ];
}
