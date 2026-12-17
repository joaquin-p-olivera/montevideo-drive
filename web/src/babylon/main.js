import {district} from './district.js';
import {babylon} from './engine.js';
import {three} from './reference.js';
import {shot,poses} from './look.js';

const $=query=>document.querySelector(query);
const params=new URLSearchParams(location.search);
const reference=params.get('renderer')==='three';
const enhanced=params.get('renderer')==='v2';
let planar=params.get('plane')!=='0';
let graded=params.get('grade')!=='0';
const test=params.has('test');
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const number=(key,min,max,fallback=0)=>clamp(Number(params.get(key)??fallback)||0,min,max);
let index=Math.trunc(number('i',0,poses.length-1)),travel=number('t',-1.5,1.5);
let wet=params.get('wet')!=='0',ssr=params.get('ssr')!=='0',playing=false;
let yaw=number('yaw',-Math.PI,Math.PI),zoom=number('zoom',.7,1.5,1);
function update(){
  const url=new URL(location.href);
  for(const [key,value] of Object.entries({wet:+wet,ssr:+ssr,plane:+planar,grade:+graded,i:index,t:travel,yaw,zoom}))
    url.searchParams.set(key,value);
  url.searchParams.set('renderer',reference?'babylon':'three');
  $('#switch').href=url.href;
  $('#switch').textContent=reference?'Ver Babylon.js · WebGPU':'Ver Three.js · WebGL 2';
  url.searchParams.set('renderer',enhanced?'babylon':'v2');
  $('#variant').href=url.href;
  $('#variant').textContent=enhanced?'Ver Babylon original':'Ver Babylon v2';
  $('#plane').hidden=!enhanced;
  $('#plane').disabled=!wet;
  $('#plane').ariaPressed=String(planar&&wet);
  $('#grade').hidden=!enhanced;
  $('#grade').ariaPressed=String(graded);
  $('#ssr').ariaPressed=String(ssr);
  $('#wet').ariaPressed=String(wet);
  $('#play').textContent=playing?'Pausar':'Recorrer';
  Array.from($('#poses').children,(button,i)=>{button.ariaPressed=String(i===index);});
}
const next=()=>new Promise(resolve=>requestAnimationFrame(resolve));
async function start(){
  update();
  if(test)document.body.classList.add('clean');
  if(!reference&&!navigator.gpu)throw Error('WebGPU no disponible. Usá HTTPS o localhost en un navegador compatible.');
  const canvas=$('canvas'),data=await district(enhanced);
  const engine=await (reference?three:babylon)(canvas,data,ssr,{enhanced,graded,planar});
  $('#engine').textContent=engine.name;
  function pose(){
    const p=shot(index,travel);
    const x=p.eye[0]-p.aim[0],z=p.eye[2]-p.aim[2];
    p.eye[0]=p.aim[0]+zoom*(x*Math.cos(yaw)+z*Math.sin(yaw));
    p.eye[2]=p.aim[2]+zoom*(z*Math.cos(yaw)-x*Math.sin(yaw));
    engine.setPose(p);
  }
  function render(){
    pose();
    engine.draw();
    update();
  }
  pose();
  engine.wet(wet);
  await engine.present();
  let phase=Math.asin(travel/1.5),last=0,queued=false;
  function schedule(){
    if(queued)return;
    queued=true;
    requestAnimationFrame(now=>{
      queued=false;
      if(playing){
        if(last)phase+=(now-last)*.00055;
        travel=1.5*Math.sin(phase);
        last=now;
        schedule();
      }
      render();
    });
  }
  poses.forEach(([name],i)=>{
    const button=document.createElement('button');
    button.textContent=name;
    button.onclick=()=>{
      index=i;
      travel=yaw=phase=0;
      zoom=1;
      schedule();
    };
    $('#poses').append(button);
  });
  $('#play').onclick=()=>{playing=!playing;last=0;schedule();};
  $('#wet').onclick=()=>{engine.wet(wet=!wet);schedule();};
  $('#plane').onclick=()=>{engine.planar(planar=!planar);schedule();};
  $('#grade').onclick=()=>{engine.grade(graded=!graded);schedule();};
  $('#ssr').onclick=()=>{engine.ssr(ssr=!ssr);schedule();};
  canvas.onpointerdown=e=>canvas.setPointerCapture(e.pointerId);
  canvas.onpointermove=e=>{
    if(canvas.hasPointerCapture(e.pointerId)){
      yaw=clamp(yaw-e.movementX*.005,-Math.PI,Math.PI);
      schedule();
    }
  };
  canvas.onwheel=e=>{zoom=clamp(zoom*Math.exp(e.deltaY*.001),.7,1.5);schedule();};
  window.addEventListener('keydown',e=>{if(e.code==='KeyH')document.body.classList.toggle('clean');});
  window.addEventListener('resize',()=>{engine.resize();schedule();});
  $('#status').hidden=true;
  update();
  if(test){
    window.study={
      stats:()=>({...engine.stats(),enhanced,graded,wet,index,travel,triangles:data.groups.reduce((sum,g)=>sum+g.indices.length/3,0)}),
      async frame(i,t,reflections=true,rain=true){
        index=i;travel=t;
        engine.ssr(ssr=reflections);
        engine.wet(wet=rain);
        render();
        await next();
        await next();
        return this.stats();
      }
    };
    console.log('ready',window.study.stats());
    window.ready=true;
  }
}
start().catch(error=>{
  console.error(error.stack||error);
  $('#engine').textContent='Sin imagen';
  $('#status span').textContent=error.message+' Podés cambiar de motor arriba.';
  document.body.classList.remove('clean');
  if(test)window.failed=true;
});
