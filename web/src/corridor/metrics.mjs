// Interval statistics use uncapped wall time between drawn frames. A zero dt
// seeds the owner after startup/resume without charging hidden-tab time.
const round = x => Math.round(x*10)/10;
const columns = {
  seconds:'segundos', owner:'sector', frames:'intervalos', fps:'fps', p95Ms:'p95_ms',
  maxMs:'max_ms', stalls70:'intervalos_70ms', crossings:'cruces',
  groundReadyCrossings:'suelo_listo', driveReadyCrossings:'conduccion_lista',
  readyCrossings:'cruces_completos', blocks:'bloqueos_carga', blockedMs:'bloqueo_ms',
  downloads:'glb_recibidos', downloadBytes:'glb_bytes', cancelled:'cancelaciones',
  disposed:'capas_liberadas', peakPending:'pico_solicitudes',
  peakReservedBytes:'pico_glb_residentes_y_reservados_bytes',
  peakMemoryBytes:'pico_geometria_texturas_bytes', peakUnknownTextures:'pico_texturas_sin_medida',
};

export class CorridorMetrics {
  constructor() { this.reset(); }

  reset() {
    this.seconds=this.frames=this.maxMs=this.stalls70=0;
    this.owner=null;
    this.crossings=this.readyCrossings=this.groundReadyCrossings=this.driveReadyCrossings=0;
    this.peakReservedBytes=this.peakMemoryBytes=this.peakUnknownTextures=this.peakPending=0;
    this.downloads=this.downloadBytes=this.cancelled=this.disposed=0;
    this.blocks=this.blockedMs=0;
    this.blocked=false;
    this.histogram=new Map();
    this.rows=[];
    this.nextRow=10;
  }

  sample(dt, stream, {blocked=false}={}) {
    if (!Number.isFinite(dt) || dt<0) return;
    const {owner, memory, pending} = stream;
    // Readiness belongs to the first observed frame in the new sector.
    // Loading its props on a later frame must not repair that crossing.
    const crossed=!!owner && !!this.owner && owner!==this.owner;
    if (crossed) {
      this.crossings++;
      if (stream.groundReady) this.groundReadyCrossings++;
      if (stream.driveReady) this.driveReadyCrossings++;
      if (stream.ready) this.readyCrossings++;
    }
    if (owner) this.owner=owner;
    if (dt>0) {
      const ms=dt*1000;
      this.frames++;
      this.seconds+=dt;
      this.maxMs=Math.max(this.maxMs,ms);
      if (ms>=70) this.stalls70++;
      const bin=Math.round(ms*10);
      this.histogram.set(bin,(this.histogram.get(bin)??0)+1);
      // blocked is true for the step whose requested move was held back.
      if (blocked) {
        if (!this.blocked) this.blocks++;
        this.blockedMs+=ms;
      }
    }
    this.blocked=dt>0 && blocked;
    // The manager's counters are cumulative. A cached response still counts
    // as a GLB payload, but is not evidence of the wire transfer size.
    this.downloads=stream.downloadedFiles;
    this.downloadBytes=stream.downloadedBytes;
    this.cancelled=stream.cancelled;
    this.disposed=stream.disposed;
    this.peakPending=Math.max(this.peakPending,pending.length);
    this.peakReservedBytes=Math.max(this.peakReservedBytes,stream.residentAndReservedBytes);
    this.peakMemoryBytes=Math.max(this.peakMemoryBytes,
      memory.peak.bytes ?? (memory.geometryBytes+memory.textureBytes));
    this.peakUnknownTextures=Math.max(this.peakUnknownTextures,memory.peak.unknownTextures);
    if (crossed || this.seconds+1e-7>=this.nextRow) {
      this.rows.push(this.snapshot());
      // Retain recent checkpoints while totals always cover the whole drive.
      if (this.rows.length>720) this.rows.shift();
      this.nextRow=10*(1+Math.floor((this.seconds+1e-7)/10));
    }
  }

  p95() {
    let rank=Math.ceil(this.frames*.95);
    for (const bin of [...this.histogram.keys()].sort((a,b)=>a-b)) {
      rank-=this.histogram.get(bin);
      if (rank<=0) return bin/10;
    }
    return 0;
  }

  snapshot() {
    const out={};
    for (const key of Object.keys(columns)) out[key]=this[key];
    out.seconds=Number(this.seconds.toFixed(3));
    out.fps=this.seconds ? round(this.frames/this.seconds) : 0;
    out.maxMs=round(this.maxMs);
    out.blockedMs=round(this.blockedMs);
    out.p95Ms=this.p95();
    return out;
  }

  csv() {
    // Snapshot on demand. Exporting never resets the live session.
    const rows=this.rows.slice();
    if (rows.at(-1)?.frames===this.frames) rows.pop();
    rows.push(this.snapshot());
    return [Object.values(columns).join(','), ...rows.map(r=>
      Object.keys(columns).map(k=>r[k]).join(','))].join('\r\n');
  }
}
