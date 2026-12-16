// Optional, bounded WebGL2 timer queue. Never wait on an unfinished query.
// CPU slices are elapsed JS submission time and may include driver stalls.
export class GpuTimers {
  constructor(gl) {
    this.gl=gl;
    this.ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.pending=[];
    this.last={};
  }
  clear() {
    if(this.active) this.end();
    for(const {query} of this.pending) this.gl.deleteQuery(query);
    this.pending.length=0;
    this.last={};
  }
  poll() {
    const {gl,ext}=this;
    if(!ext || !this.pending.length) return;
    if(gl.getParameter(ext.GPU_DISJOINT_EXT)) { this.clear(); return; }
    while(this.pending.length) {
      const {name,query}=this.pending[0];
      if(!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)) break;
      this.last[name]=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;
      gl.deleteQuery(query);
      this.pending.shift();
    }
  }
  begin(name) {
    if(!this.ext || this.pending.length>=8 || this.active) return;
    const query=this.gl.createQuery();
    if(!query) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT,query);
    this.active={query,name};
  }
  end() {
    if(!this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active=null;
  }
}

// Each CPU category can appear more than once in a frame. Sum its parts
// before comparing against the window peak. Peaks need not coincide.
const cpuRows = {
  frame: 'Cuadro completo',
  simulation: 'Simulación',
  culler: 'Visibilidad',
  world: 'Mundo',
  reflections: 'Reflejos',
  render: 'Envío de escena',
  hud: 'Interfaz',
};
const passRows = {
  color: '  · Color y sombras',
  gtao: '  · Oclusión (GTAO)',
  post: '  · Otros efectos',
  direct: '  · Directo',
};
const cpuKeys = Object.keys(cpuRows), passKeys = Object.keys(passRows);
const keys = [...cpuKeys, ...passKeys];
const zeros = (names = keys) => Object.fromEntries(names.map(k => [k, 0]));

function cpuMeter(render, passes) {
  const values = zeros(), sums = zeros(), peaks = zeros();
  const calls = zeros(passKeys), triangles = zeros(passKeys);
  let startCalls, startTriangles, remainder;
  // Only wrap the two non-overlapping composer passes while F3 is open.
  // Three's render counters accumulate across all passes in diagnostic mode.
  const restore = [];
  for (const key of ['color', 'gtao']) {
    const pass = passes[key];
    if (!pass) continue;
    const original = pass.render;
    function measured(...args) {
      const c = render.calls, t = render.triangles, before = performance.now();
      const result = original.apply(this, args);
      values[key] += performance.now() - before;
      calls[key] += render.calls - c;
      triangles[key] += render.triangles - t;
      return result;
    }
    pass.render = measured;
    restore.push(() => { if (pass.render === measured) pass.render = original; });
  }
  let frames = 0, windowId = 0, summary = null, start, previous, lastRefresh;
  function mark(key) {
    const now = performance.now();
    values[key] += now - previous;
    previous = now;
  }
  return {
    dispose() { for (const reset of restore) reset(); },
    calls, triangles,
    start() {
      for (const k of keys) values[k] = 0;
      for (const k of passKeys) calls[k] = triangles[k] = 0;
      start = previous = performance.now();
    },
    mark,
    scene(usePost) {
      mark('reflections');
      remainder = usePost ? 'post' : 'direct';
      startCalls = render.calls;
      startTriangles = render.triangles;
    },
    hud() {
      mark('render');
      // Include composer setup, buffer swaps and remaining effects. This
      // partitions the existing CPU slice, without starting GPU queries.
      values[remainder] = Math.max(0, values.render - values.color - values.gtao);
      calls[remainder] = render.calls - startCalls - calls.color - calls.gtao;
      triangles[remainder] = render.triangles - startTriangles - triangles.color - triangles.gtao;
    },
    finish() {
      mark('hud');
      values.frame = previous - start;
      frames++;
      for (const k of keys) {
        sums[k] += values[k];
        peaks[k] = Math.max(peaks[k], values[k]);
      }
      if (summary && previous - lastRefresh < 500) return null;
      lastRefresh = previous;
      const meanMs = zeros(), peakMs = { ...peaks };
      for (const k of keys) {
        meanMs[k] = sums[k] / frames;
        sums[k] = peaks[k] = 0;
      }
      summary = { windowId: ++windowId, frames, meanMs, peakMs };
      frames = 0;
      return summary;
    },
    snapshot() {
      if (!summary) return null;
      const pick = (obj, names) => Object.fromEntries(names.map(k => [k, obj[k]]));
      const times = names => ({ meanMs: pick(summary.meanMs, names),
        peakMs: pick(summary.peakMs, names), lastMs: pick(values, names) });
      return { ...summary, ...times(cpuKeys),
        passes: { ...times(passKeys), calls: { ...calls }, triangles: { ...triangles } } };
    },
  };
}

const ms=t=>Number.isFinite(t)?t.toFixed(1)+' ms':'—';
const count=n=>n.toLocaleString('es-UY');
export function diagnostics(renderer,quality,enabled,passes={}) {
  const button=document.querySelector('#fps');
  const panel=document.querySelector('#diagnostics');
  const rows=panel.querySelector('dl');
  const trace=panel.querySelector('canvas'), ctx=trace.getContext('2d');
  // Keep the F3 overlay narrow, with both statistics on one line per slice.
  rows.style.rowGap='2px';
  const display = cpuKeys.flatMap(k => k === 'render' ? [k,...passKeys] : [k]);
  const labels=['Resolución','Cuadro · p95','CPU · ms',...display.map(k=>cpuRows[k] ?? passRows[k]),
    'GPU · reflejos','GPU · escena y efectos','Dibujos · reflejos','Dibujos · total',
    'Triángulos','Geometrías · texturas','Memoria JS'];
  const cells=labels.map(label=>{
    const dt=document.createElement('dt'), dd=document.createElement('dd');
    dt.textContent=label;
    rows.append(dt,dd);
    return {dt,dd};
  });
  let timers=null, cpu=null, calls, tick=0;
  let samples=[], history=[];
  function toggle(on) {
    panel.hidden=!on;
    button.setAttribute('aria-expanded',String(on));
    if(on) timers=new GpuTimers(renderer.getContext());
    else { timers?.clear(); timers=null; }
    panel.querySelector('strong').textContent='Rendimiento · '+quality;
    samples=[]; history=[]; tick=0;
    cpu?.dispose();
    cpu=on ? cpuMeter(renderer.info.render, passes) : null;
  }
  button.onclick=()=>toggle(panel.hidden);
  panel.querySelector('button').onclick=()=>toggle(false);
  addEventListener('keydown',e=>{
    if(e.code==='F3' && !e.repeat){ e.preventDefault(); toggle(panel.hidden); }
  });
  toggle(enabled);
  return {
    get enabled(){ return !!timers; },
    cpu: () => cpu?.snapshot() ?? null,
    mark: key => cpu.mark(key),
    start(dt) {
      timers.poll();
      if(dt>0) {
        samples.push(dt*1000);
        history.push(dt*1000);
        if(history.length>90) history.shift();
      }
      renderer.info.reset();
      cpu.start();
      tick++;
    },
    reflections() {
      cpu.mark('world');
      if(tick%4===1) timers.begin('reflections');
    },
    scene(usePost) {
      cpu.scene(usePost);
      calls=renderer.info.render.calls;
      timers.end();
      if(tick%4===1) timers.begin('scene');
    },
    hud() {
      timers.end();
      cpu.hud();
    },
    finish() {
      const window = cpu.finish();
      if (!window) return;
      samples.sort((a,b)=>a-b);
      const p95=samples[Math.ceil(.95*samples.length)-1];
      samples.length=0;
      const {render,memory}=renderer.info;
      const gpu=name=>timers.ext?ms(timers.last[name]):'No disponible';
      const values=[renderer.domElement.width+' × '+renderer.domElement.height,ms(p95),
        'Media / pico',...display.map(k=>window.meanMs[k].toFixed(1)+' / '+window.peakMs[k].toFixed(1)),
        gpu('reflections'),gpu('scene'),count(calls),
        count(render.calls),count(render.triangles),count(memory.geometries)+' · '+count(memory.textures),
        performance.memory ? Math.round(performance.memory.usedJSHeapSize/1048576)+' MiB':'No disponible'];
      values.forEach((v,i)=>{ cells[i].dd.textContent=v; });
      for (const k of passKeys) {
        const {dt,dd} = cells[labels.indexOf(passRows[k])];
        dt.hidden = dd.hidden = !cpu.calls[k] && !window.peakMs[k];
        dt.title = dd.title = count(cpu.calls[k]) + ' dibujos · ' +
          count(cpu.triangles[k]) + ' triángulos (último cuadro)';
      }
      ctx.clearRect(0,0,270,48);
      history.forEach((t,i)=>{
        const height=Math.min(48,t*.8);
        ctx.fillStyle=t>33.34?'#ff937c':t>16.67?'#ffcf33':'#79d6c2';
        ctx.fillRect(270-3*(history.length-i),48-height,2,height);
      });
    }
  };
}
