// Opt-in, local diagnostic. Use wall time between presented game frames,
// excluding the map, loading screen and hidden tab (pacer resets to dt=0).
export class SessionReport {
  constructor() {
    this.rows = [];
    this.intervals = [];
    this.seconds = this.elapsed = 0;
    this.minWidth = Infinity;
    this.maxWidth = this.shopPeak = 0;
  }

  sample(dt, width, shopMs, limit) {
    if (this.rows.length >= 15 || !(dt > 0) || !Number.isFinite(dt)) return false;
    this.elapsed += dt;
    this.seconds += dt;
    this.intervals.push(dt * 1000);
    this.minWidth = Math.min(this.minWidth, width);
    this.maxWidth = Math.max(this.maxWidth, width);
    if (shopMs == null) this.shopPeak = null;
    else if (this.shopPeak != null) this.shopPeak = Math.max(this.shopPeak, shopMs);
    if (this.elapsed + 1e-7 < 60 * (this.rows.length + 1)) return false;
    const times = this.intervals.sort((a, b) => a - b);
    this.rows.push([
      this.rows.length + 1,
      limit,
      (times.length / this.seconds).toFixed(2),
      times[Math.ceil(0.95 * times.length) - 1].toFixed(1),
      times.at(-1).toFixed(1),
      this.minWidth,
      this.maxWidth,
      this.shopPeak?.toFixed(1) ?? '',
    ]);
    this.seconds = this.maxWidth = this.shopPeak = times.length = 0;
    this.minWidth = Infinity;
    return true;
  }
}

export function sessionLink(panel) {
  const link = document.createElement('a');
  link.style.cssText = 'display:block;color:var(--accent);margin-top:6px';
  link.download = 'montevideo-drive.csv';
  panel.querySelector('strong').after(link);
  let report;
  function reset() {
    report = new SessionReport();
    link.removeAttribute('href');
    link.textContent = 'Prueba de 15 min · primer informe al minuto';
  }
  reset();
  return {
    reset,
    sample(dt, width, shopMs, limit) {
      if (!report.sample(dt, width, shopMs, limit)) return;
      const header = 'minuto,limite_fps,fps,p95_ms,max_ms,ancho_min_px,ancho_max_px,vidrieras_cpu_max_ms';
      const csv = [header, ...report.rows.map((row) => row.join(','))].join('\r\n');
      link.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
      link.textContent = 'Descargar CSV · ' + report.rows.length + '/15 min';
    },
  };
}
