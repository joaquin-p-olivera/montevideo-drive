// Interval statistics use uncapped wall time between drawn frames. A zero dt
// seeds the owner after startup/resume without charging hidden-tab time.
const round = (x) => Math.round(x * 10) / 10;
const precise = (x) => Math.round(x * 1000) / 1000;
const columns = {
  seconds: 'segundos',
  owner: 'sector',
  frames: 'intervalos',
  fps: 'fps',
  p95Ms: 'p95_ms',
  maxMs: 'max_ms',
  stalls70: 'intervalos_70ms',
  crossings: 'cruces',
  groundReadyCrossings: 'suelo_listo',
  driveReadyCrossings: 'conduccion_lista',
  readyCrossings: 'cruces_completos',
  blocks: 'bloqueos_carga',
  blockedMs: 'bloqueo_ms',
  downloads: 'glb_recibidos',
  downloadBytes: 'glb_bytes',
  cancelled: 'cancelaciones',
  disposed: 'capas_liberadas',
  peakPending: 'pico_solicitudes',
  peakReservedBytes: 'pico_glb_residentes_y_reservados_bytes',
  peakMemoryBytes: 'pico_geometria_texturas_bytes',
  peakUnknownTextures: 'pico_texturas_sin_medida',
  stage: 'etapa',
  effects: 'efectos_omitidos_o_all',
  fixed: 'resolucion_fija',
  endurance: 'prueba_15_min',
  lap: 'vuelta',
  progress: 'posicion_ruta_m',
  reverse: 'regreso',
  guided: 'guia',
  intervalMs: 'intervalo_ms',
  intervalSector: 'sector_anterior',
  maxSector: 'sector_inicio_max',
  maxEndSector: 'sector_fin_max',
  maxAt: 'segundo_max',
  width: 'ancho_px',
  height: 'alto_px',
  draws: 'dibujos',
  triangles: 'triangulos',
  memoryBytes: 'geometria_texturas_bytes',
  cpuSamples: 'muestras_cpu',
  gpuSamples: 'muestras_gpu',
  cpuMs: 'cpu_media_ms',
  gpuMs: 'gpu_media_ms',
  previousCpuMs: 'cpu_anterior_ms',
  phase: 'fase_mayor_intervalo',
  phaseMs: 'fase_mayor_ms',
  phaseKey: 'capa_mayor_intervalo',
};
const passes = {
  reflections: 'reflejos',
  color: 'color_sombras',
  ao: 'gtao',
  light: 'luz',
  bloom: 'bloom',
  output: 'salida',
  grade: 'tono',
  aa: 'aa',
};
const phases = {
  fetch: 'descarga',
  hash: 'hash',
  decode: 'decodificacion',
  style: 'materiales',
  batch: 'agrupacion',
  ground: 'suelo',
  mount: 'montaje',
  dispose: 'liberacion',
};
const title = (s) => s[0].toUpperCase() + s.slice(1);
for (const unit of ['cpu', 'gpu'])
  for (const [pass, label] of Object.entries(passes))
    columns[unit + title(pass) + 'Ms'] = unit + '_' + label + '_media_ms';
for (const [phase, label] of Object.entries(phases)) {
  columns['peak' + title(phase) + 'Ms'] = 'pico_' + label + '_ms';
  columns[phase + 'Key'] = 'capa_pico_' + label;
}

// Keep external labels (e.g. effect switches) inert in spreadsheet readers.
function csvValue(value) {
  if (typeof value !== 'string') return value;
  const literal = /^\s*[=+@-]/.test(value) ? "'" + value : value;
  return /[",\r\n]/.test(literal) ? '"' + literal.replaceAll('"', '""') + '"' : literal;
}

export class CorridorMetrics {
  constructor() {
    this.reset();
  }

  // Pass stream.snapshot() BEFORE moving back to the start with R. Manager
  // counters live for the whole page, not just for one measurement.
  reset(baseline = null) {
    this.baseline = baseline;
    this.seconds = this.frames = this.maxMs = this.stalls70 = 0;
    this.owner = this.intervalSector = this.maxSector = this.maxEndSector = this.maxAt = null;
    this.intervalMs = 0;
    this.crossings = this.readyCrossings = this.groundReadyCrossings = this.driveReadyCrossings = 0;
    this.peakReservedBytes = this.peakMemoryBytes = this.peakUnknownTextures = this.peakPending = 0;
    this.downloads = this.downloadBytes = this.cancelled = this.disposed = 0;
    this.blocks = this.blockedMs = 0;
    this.blocked = false;
    this.histogram = new Map();
    this.rows = [];
    this.nextRow = 10;
    this.stage = this.effects = this.lap = this.progress = this.reverse = this.guided = null;
    this.fixed = this.endurance = null;
    this.width = this.height = this.draws = this.triangles = this.memoryBytes = null;
    this.previousCpuMs = this.lastCpuMs = null;
    this.phase = this.phaseMs = this.phaseKey = null;
    this.cpu = {};
    this.gpu = {};
    this.cpuSamples = this.gpuSamples = 0;
    this.peaks = {};
  }

  // GPU samples arrive asynchronously. Compute averages only over fresh,
  // complete samples. Missing passes stay blank, intermittent passes are
  // amortized over all measured frames (not just frames when they ran).
  recordProfile(profile, dt) {
    this.previousCpuMs = dt > 0 ? this.lastCpuMs : null;
    this.lastCpuMs = profile?.cpuMs ?? null;
    this.phase = this.phaseMs = this.phaseKey = null;
    if (!profile) return;
    this.width = profile.width;
    this.height = profile.height;
    this.draws = profile.draws;
    this.triangles = profile.triangles;
    for (const unit of ['cpu', 'gpu']) {
      const total = profile[unit + 'Ms'];
      if (!Number.isFinite(total)) continue;
      const sums = this[unit];
      this[unit + 'Samples']++;
      sums.total = (sums.total ?? 0) + total;
      for (const [key, ms] of Object.entries(profile[unit] ?? {})) sums[key] = (sums[key] ?? 0) + ms;
    }
    // These wall times can overlap. A coincident slow layer is evidence
    // for investigation, not a duration to add to the CPU or GPU total.
    for (const [phase, t] of Object.entries(profile.timings ?? {})) {
      if (!this.peaks[phase] || this.peaks[phase].max < t.max) this.peaks[phase] = t;
      if (this.phaseMs === null || t.max > this.phaseMs) {
        this.phase = phase;
        this.phaseMs = precise(t.max);
        this.phaseKey = t.key;
      }
    }
  }

  sample(
    dt,
    stream,
    { blocked = false, profile, stage, lap, effects, progress, reverse, guided, fixed, endurance } = {}
  ) {
    if (!Number.isFinite(dt) || dt < 0) return;
    const { owner, memory, pending } = stream;
    const newLap = this.lap != null && lap != null && this.lap !== lap;
    this.stage = stage ?? this.stage;
    this.effects = effects ?? this.effects;
    this.lap = lap ?? this.lap;
    if (Number.isFinite(progress)) this.progress = round(progress);
    if (reverse != null) this.reverse = Number(reverse);
    if (guided != null) this.guided = Number(guided);
    if (fixed != null) this.fixed = Number(fixed);
    if (endurance != null) this.endurance = Number(endurance);
    const resized =
      profile && this.width != null && (profile.width !== this.width || profile.height !== this.height);
    this.recordProfile(profile, dt);
    // dt spans the previous and current owner. Record both so a stall
    // during a crossing is not silently attributed to the incoming tile.
    this.intervalSector = this.owner ?? owner;
    this.intervalMs = round(dt * 1000);
    const crossed = !!owner && !!this.owner && owner !== this.owner;
    if (crossed) {
      this.crossings++;
      if (stream.groundReady) this.groundReadyCrossings++;
      if (stream.driveReady) this.driveReadyCrossings++;
      if (stream.ready) this.readyCrossings++;
    }
    if (owner) this.owner = owner;
    if (dt > 0) {
      const ms = dt * 1000;
      this.frames++;
      this.seconds += dt;
      if (ms > this.maxMs) {
        this.maxMs = ms;
        this.maxAt = precise(this.seconds);
        this.maxSector = this.intervalSector;
        this.maxEndSector = owner;
      }
      if (ms >= 70) this.stalls70++;
      const bin = Math.round(ms * 10);
      this.histogram.set(bin, (this.histogram.get(bin) ?? 0) + 1);
      // blocked is true for the step whose requested move was held back.
      if (blocked) {
        if (!this.blocked) this.blocks++;
        this.blockedMs += ms;
      }
    }
    this.blocked = dt > 0 && blocked;
    // A cached response still counts as a GLB payload, not wire transfer.
    const base = this.baseline;
    this.downloads = stream.downloadedFiles - (base?.downloadedFiles ?? 0);
    this.downloadBytes = stream.downloadedBytes - (base?.downloadedBytes ?? 0);
    this.cancelled = stream.cancelled - (base?.cancelled ?? 0);
    this.disposed = stream.disposed - (base?.disposed ?? 0);
    this.peakPending = Math.max(this.peakPending, pending.length);
    this.peakReservedBytes = Math.max(this.peakReservedBytes, stream.residentAndReservedBytes);
    this.memoryBytes = memory.bytes ?? (memory.geometryBytes ?? 0) + (memory.textureBytes ?? 0);
    // The manager's lifetime peak may predate R. Use frame observations
    // for a repeated run, including resources resident at its first frame.
    const peak = base ? memory : memory.peak;
    this.peakMemoryBytes = Math.max(this.peakMemoryBytes, peak.bytes ?? this.memoryBytes);
    this.peakUnknownTextures = Math.max(this.peakUnknownTextures, peak.unknownTextures ?? 0);
    if (crossed || dt >= 0.07 || newLap || resized || this.seconds + 1e-7 >= this.nextRow) {
      this.rows.push(this.snapshot());
      // Retain recent checkpoints while totals always cover the whole drive.
      if (this.rows.length > 720) this.rows.shift();
      this.nextRow = 10 * (1 + Math.floor((this.seconds + 1e-7) / 10));
    }
  }

  p95() {
    let rank = Math.ceil(this.frames * 0.95);
    for (const bin of [...this.histogram.keys()].sort((a, b) => a - b)) {
      rank -= this.histogram.get(bin);
      if (rank <= 0) return bin / 10;
    }
    return 0;
  }

  snapshot() {
    const out = {};
    for (const key of Object.keys(columns)) out[key] = this[key];
    out.seconds = precise(this.seconds);
    out.fps = this.seconds ? round(this.frames / this.seconds) : 0;
    out.maxMs = round(this.maxMs);
    out.blockedMs = round(this.blockedMs);
    out.p95Ms = this.p95();
    if (this.previousCpuMs != null) out.previousCpuMs = precise(this.previousCpuMs);
    for (const unit of ['cpu', 'gpu']) {
      const n = this[unit + 'Samples'];
      const mean = (k) => (n && this[unit][k] != null ? precise(this[unit][k] / n) : null);
      out[unit + 'Ms'] = mean('total');
      for (const pass of Object.keys(passes)) out[unit + title(pass) + 'Ms'] = mean(pass);
    }
    for (const phase of Object.keys(phases)) {
      const peak = this.peaks[phase];
      out['peak' + title(phase) + 'Ms'] = peak ? precise(peak.max) : null;
      out[phase + 'Key'] = peak?.key ?? null;
    }
    return out;
  }

  csv() {
    // Snapshot on demand. Exporting never resets the live session.
    const rows = this.rows.slice();
    if (rows.at(-1)?.frames === this.frames) rows.pop();
    rows.push(this.snapshot());
    return [
      Object.values(columns).join(','),
      ...rows.map((r) =>
        Object.keys(columns)
          .map((k) => csvValue(r[k]))
          .join(',')
      ),
    ].join('\r\n');
  }
}
