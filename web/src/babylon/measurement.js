// Measure browser presentation cadence. A requestAnimationFrame interval
// includes scheduling, compositing and vsync, not just GPU execution time.
export function summarize(intervals){
  const sorted=intervals.slice().sort((a,b)=>a-b);
  if(!sorted.length||sorted.some(i=>!Number.isFinite(i)||i<=0))throw Error('Muestra de tiempo insuficiente');
  const quantile=q=>+sorted[Math.ceil(sorted.length*q)-1].toFixed(2);
  const ms=intervals.reduce((a,b)=>a+b,0);
  return {frames:intervals.length,durationMs:Math.round(ms),
    fps:+(1000*intervals.length/ms).toFixed(1),p50Ms:quantile(.5),p95Ms:quantile(.95)};
}

export async function measure(engine,pose,config,progress,signal){
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const viewport=()=>[innerWidth,innerHeight,devicePixelRatio].join('/');
  const initial=viewport();
  const check=()=>{
    if(signal.aborted||document.hidden||initial!==viewport())
      throw Error('Medición interrumpida. Mantené la ventana visible y del mismo tamaño.');
  };
  // One second to warm up. Same time-based orbit on all devices.
  const intervals=[],calls=[];
  const warm=await frame();
  let t=warm;
  do {
    check();
    engine.setPose(pose(0,-1.2));
    engine.draw();
    t=await frame();
  }while(t-warm<1000);
  const start=t;
  while(t-start<8000){
    check();
    const u=(t-start)/8000;
    engine.setPose(pose(0,-1.2*Math.cos(2*Math.PI*u)));
    engine.draw();
    calls.push(engine.calls());
    progress(Math.ceil(8-8*u));
    const next=await frame();
    if(next>t)intervals.push(next-t);
    t=next;
  }
  check();
  const {width,height,webgpu}=engine.stats();
  return {...config,engine:engine.name,webgpu,width,height,userAgent:navigator.userAgent,
    date:new Date().toISOString(),route:'Rivera 2.4 m out and back',...summarize(intervals),
    drawCallsMean:Math.round(calls.reduce((a,b)=>a+b,0)/calls.length),intervalsMs:intervals};
}

export function results(){
  const key='rivera-lab-measurements-v2';
  let records=[];
  try{records=JSON.parse(localStorage.getItem(key)||'[]');}catch{/* Private mode. */}
  if(!Array.isArray(records))records=[];
  const panel=document.querySelector('#report');
  function display(){
    const list=panel.querySelector('tbody');
    list.replaceChildren();
    for(const item of records.slice(-6).reverse()){
      const tr=list.insertRow();
      const look=[item.wet?'Mojado':'Seco',item.ssr?'SSR':'',item.planar?'Plano':'',item.graded?'Color':''].filter(Boolean).join(' · ');
      for(const value of [item.engine,look,item.width+'×'+item.height,item.frames,item.fps,item.p50Ms,item.p95Ms,item.drawCallsMean])
        tr.insertCell().textContent=value;
    }
    panel.showModal();
  }
  const history=document.querySelector('#history');
  history.hidden=!records.length;
  history.onclick=display;
  panel.querySelector('button').onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(records,null,2)],{type:'application/json'}));
    const a=document.createElement('a');
    a.href=url;
    a.download='rivera-mediciones.json';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(url),5000);
  };
  return row=>{
    records=[...records.slice(-11),row];
    try{localStorage.setItem(key,JSON.stringify(records));}catch{/* Download remains available. */}
    history.hidden=false;
    display();
  };
}
