import {summarize} from './measurement.js';

// Same input at the same simulation tick, independent of monitor frequency.
const forward=new Set(['KeyW']),right=new Set(['KeyD']);
export function route(sim){
  let tick=0;
  return seconds=>{
    const end=Math.min(520,Math.round(seconds*60));
    if(end<tick)throw Error('Route must advance monotonically');
    while(tick<end){
      sim.step(1/60,tick<104||tick>=188?forward:right);
      tick++;
    }
    sim.engine.setPose(sim.drive.pose());
  };
}

export function timing(samples){
  if(!samples.length)return null;
  const sorted=samples.slice().sort((a,b)=>a-b);
  const q=p=>+sorted[Math.ceil(p*sorted.length)-1].toFixed(3);
  return {samples:sorted.length,p50Ms:q(.5),p95Ms:q(.95)};
}

export const levels=['Ligera','Normal','Intensa'];
export async function benchmark(sim,level,settings,progress,signal){
  const engine=sim.engine,frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const check=()=>{
    if(signal.aborted||document.hidden)throw Error('Medición cancelada. Mantené la ventana visible y sin cambiar el tamaño.');
  };
  check();
  sim.reset(level);
  engine.setPose(sim.drive.pose());
  await engine.present();
  const gpu=engine.gpu(true);
  try{
    const warm=await frame();
    let t=warm;
    do{
      check();
      engine.draw();
      t=await frame();
    }while(t-warm<1000);
    const start=t,advance=route(sim);
    let reads=gpu?.count;
    const intervals=[],cpu=[],gpuMs=[],calls=[];
    while(t-start<8000){
      check();
      const elapsed=(t-start)/1000;
      progress(level,Math.ceil(8-elapsed));
      const begin=performance.now();
      advance(elapsed);
      engine.draw();
      cpu.push(performance.now()-begin);
      calls.push(engine.calls());
      const next=await frame();
      if(next>t)intervals.push(next-t);
      t=next;
      // Babylon resolves timestamp queries asynchronously in nanoseconds.
      // Never repeat an old result or substitute a RAF interval.
      if(gpu&&gpu.count!==reads){
        reads=gpu.count;
        if(Number.isFinite(gpu.current)&&gpu.current>0)gpuMs.push(gpu.current/1e6);
      }
    }
    check();
    const {width,height,webgpu,triangles,player,cars,people,activeTiles}=sim.stats();
    return {...settings,engine:engine.name,webgpu,width,height,userAgent:navigator.userAgent,
      date:new Date().toISOString(),route:'Rivera → Solano López · 8 s',level,load:levels[level],
      triangles,cars,people,activeTiles,distanceM:+player.distance.toFixed(2),
      ...summarize(intervals),cpu:timing(cpu),gpu:timing(gpuMs),
      drawCallsMean:Math.round(calls.reduce((a,b)=>a+b,0)/calls.length),intervalsMs:intervals};
  }finally{
    engine.gpu(false);
  }
}
