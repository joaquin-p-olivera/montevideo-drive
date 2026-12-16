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

const ms=t=>Number.isFinite(t)?t.toFixed(1)+' ms':'—';
const count=n=>n.toLocaleString('es-UY');
export function diagnostics(renderer,quality,enabled) {
  const button=document.querySelector('#fps');
  const panel=document.querySelector('#diagnostics');
  const rows=panel.querySelector('dl');
  const trace=panel.querySelector('canvas'), ctx=trace.getContext('2d');
  const labels=['Resolución','Cuadro · p95','CPU · cuadro','CPU · reflejos','GPU · reflejos',
    'GPU · escena y efectos','Dibujos · reflejos','Dibujos · total','Triángulos','Geometrías · texturas','Memoria JS'];
  const cells=labels.map(label=>{
    const dt=document.createElement('dt'), dd=document.createElement('dd');
    dt.textContent=label;
    rows.append(dt,dd);
    return dd;
  });
  let timers=null, frameStart, reflectionStart, reflectionMs, calls, tick=0, last=0;
  let samples=[], history=[];
  function toggle(on) {
    panel.hidden=!on;
    button.setAttribute('aria-expanded',String(on));
    if(on) timers=new GpuTimers(renderer.getContext());
    else { timers?.clear(); timers=null; }
    panel.querySelector('strong').textContent='Rendimiento · '+quality;
    samples=[]; history=[]; tick=0; last=0;
  }
  button.onclick=()=>toggle(panel.hidden);
  panel.querySelector('button').onclick=()=>toggle(false);
  addEventListener('keydown',e=>{
    if(e.code==='F3' && !e.repeat){ e.preventDefault(); toggle(panel.hidden); }
  });
  toggle(enabled);
  return {
    get enabled(){ return !!timers; },
    start(dt) {
      timers.poll();
      if(dt>0) {
        samples.push(dt*1000);
        history.push(dt*1000);
        if(history.length>90) history.shift();
      }
      renderer.info.reset();
      frameStart=performance.now();
      tick++;
    },
    reflections() {
      if(tick%4===1) timers.begin('reflections');
      reflectionStart=performance.now();
    },
    scene() {
      reflectionMs=performance.now()-reflectionStart;
      calls=renderer.info.render.calls;
      timers.end();
      if(tick%4===1) timers.begin('scene');
    },
    finish() {
      timers.end();
      const now=performance.now();
      if (now-last<500 && tick>1) return;
      last=now;
      samples.sort((a,b)=>a-b);
      const p95=samples[Math.ceil(.95*samples.length)-1];
      samples.length=0;
      const {render,memory}=renderer.info;
      const gpu=name=>timers.ext?ms(timers.last[name]):'No disponible';
      const values=[renderer.domElement.width+' × '+renderer.domElement.height,ms(p95),
        ms(now-frameStart),ms(reflectionMs),gpu('reflections'),gpu('scene'),count(calls),
        count(render.calls),count(render.triangles),count(memory.geometries)+' · '+count(memory.textures),
        performance.memory ? Math.round(performance.memory.usedJSHeapSize/1048576)+' MiB':'No disponible'];
      values.forEach((v,i)=>{ cells[i].textContent=v; });
      ctx.clearRect(0,0,270,48);
      history.forEach((t,i)=>{
        const height=Math.min(48,t*.8);
        ctx.fillStyle=t>33.34?'#ff937c':t>16.67?'#ffcf33':'#79d6c2';
        ctx.fillRect(270-3*(history.length-i),48-height,2,height);
      });
    }
  };
}
