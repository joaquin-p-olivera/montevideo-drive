import * as THREE from 'three';
import { Car, Input } from '../player.js';
import { CarFleet, CAR_COLORS, loadCarModels } from '../cars.js';
import { wheelPose } from '../wheel-contact.js';
import { FramePacer } from '../frame-pacer.mjs';
import { initialScale } from '../frame-budget.js';
import { createStream } from './stream.mjs';
import { CorridorGround } from './ground.mjs';
import { createRoute } from './route.mjs';
import { CorridorMetrics } from './metrics.mjs';
import { landscape } from './landscape.js';
import { dashboard } from './dashboard.js';

const el = id => document.getElementById(id);
const test = new URLSearchParams(location.search).get('test') === '1';
const origin = [573856,6140256,0];
const [ox,oy] = origin;
const along = (heading,v) => [Math.cos(heading)*v,Math.sin(heading)*v];

async function json(url) {
  const res = await fetch(url);
  if (!res.ok) throw Error('HTTP '+res.status);
  return res.json();
}

async function boot() {
  const url = new URL('./corredor/world.json',location.href);
  const [catalog,data,models] = await Promise.all([
    json(url),json(new URL('route.json',url)),loadCarModels('./models',true)
  ]);
  const route = createRoute(data);
  const point = s => route.sample(s,1.4);
  const renderer = new THREE.WebGLRenderer({canvas:el('view'),antialias:true});
  const camera = new THREE.PerspectiveCamera(58,1,.12,430);
  const scene = new THREE.Scene();
  const ground = new CorridorGround();
  const car = new Car(ground.local(origin),scene,models.suv,'suv');
  document.documentElement.dataset.vehicle = 'suv';
  const pilot = car.loadPilot();
  const input = new Input(renderer.domElement);
  const fleet = new CarFleet(models.sedan.far ?? models.sedan,route.traffic(0).length,
    {colors:route.traffic(0).map(p=>CAR_COLORS[p.id%CAR_COLORS.length])});
  scene.add(...fleet.meshes);
  const world = await landscape(scene,renderer);
  const hud = dashboard(route);
  const stream = createStream({catalog,url,scene,origin,ground,onAttach(group,task) {
    world.style(group,task);
    hud.attach(group,task);
  },onDetach:hud.detach});
  const metrics = new CorridorMetrics();
  const pacer = new FramePacer();
  let progress=0, elapsed=0, blocked=false, started=false, guided=false, closed=false;
  let resetting=true, previous, raf, lastIdle=-Infinity;
  const physics = () => document.documentElement.dataset.physics;
  const position = () => [car.pos.x+ox,car.pos.y+oy];
  function resize() {
    renderer.setPixelRatio(initialScale(Math.min(devicePixelRatio,1.25),innerWidth,innerHeight));
    renderer.setSize(innerWidth,innerHeight,false);
    camera.aspect=innerWidth/innerHeight;
    camera.updateProjectionMatrix();
  }
  resize();
  addEventListener('resize',resize);

  // The survey follows a measured lane, independent of manual steering.
  // Use the same wheels, actual road heights and chase camera in both modes.
  function pose(p,speed,reverse=false) {
    car.pos.set(p.x-ox,p.y-oy);
    car.heading=p.heading+(reverse?Math.PI:0);
    car.v=speed;
    const {pitch,roll,z}=wheelPose(car.ground,car.pos.x,car.pos.y,car.heading,car.axles);
    car.z=z;
    car.mesh.position.set(car.pos.x,z,-car.pos.y);
    car.mesh.rotation.set(roll,car.heading,pitch,'YZX');
    if (car.wheels) {
      car.wheels.place(0,car.wheelDistance,0);
      car.wheels.commit(1);
    }
  }
  function draw(dt,state) {
    const [east,north]=position();
    let count=0;
    for (const p of route.traffic(elapsed)) {
      if (p.alpha<.1 || Math.hypot(p.x-east,p.y-north)>205 || !ground.readyAt(p.x,p.y)) continue;
      const h=ground.heightAt(p.x,p.y);
      fleet.setPose(count++,p.x-ox,p.y-oy,h,p.heading);
    }
    for (const mesh of fleet.meshes) mesh.count=count;
    fleet.commit();
    car.applyCamera(camera,dt);
    world.follow(car.mesh.position);
    renderer.render(scene,camera);
    hud.update({east,north,heading:car.heading,speed:car.speedKmh,progress,state,
      blocked,metrics,physics:physics(),guided,started});
  }

  function snapshot() {
    const state=stream.snapshot(), [east,north]=position();
    return {stream:state,metrics:metrics.snapshot(),ready:state.ready,groundReady:state.groundReady,
      blocked,east,north,speed:car.v,progress};
  }
  function go(s,reverse=false,render=true) {
    const p=point(s), now=performance.now();
    const dt=previous===undefined?0:(now-previous)/1000;
    previous=now;
    blocked=!ground.readyAt(p.x,p.y);
    if (!blocked) {
      progress=p.s;
      car.camInit=false;
      pose(p,0,reverse);
    }
    stream.update(...position(),along(p.heading,reverse?-18:18));
    const state=stream.snapshot();
    metrics.sample(dt,state,{blocked});
    if (render) draw(dt,state);
    return snapshot();
  }
  async function close() {
    if (closed) return;
    closed=true;
    cancelAnimationFrame(raf);
    removeEventListener('resize',resize);
    car.drive?.dispose?.();
    await stream.close();
    renderer.dispose();
  }
  addEventListener('pagehide',e=>{if(!e.persisted) close();});
  function start(auto) {
    if (resetting) return;
    if (auto) {
      const p=point(progress);
      if (!ground.readyAt(p.x,p.y)) {
        reset(progress);
      } else {
        car.place(p.x-ox,p.y-oy,p.heading);
        pose(p,0);
      }
    }
    if (!started) {
      metrics.reset();
      pacer.reset();
      started=true;
    }
    guided=auto;
    el('play').hidden=true;
    el('guide').setAttribute('aria-pressed',String(auto));
    el('guide').textContent=auto?'Tomar el volante · G':'Recorrido guiado · G';
    el('intro').textContent='WASD o flechas · Espacio para frenar · R para volver a la ruta';
    document.activeElement.blur();
  }
  function reset(s) {
    resetting=true;
    progress=s;
    blocked=false;
    const p=point(s);
    car.place(p.x-ox,p.y-oy,p.heading);
    stream.update(p.x,p.y,along(p.heading,12));
    metrics.reset();
    pacer.reset();
  }
  function drive(dt) {
    if (guided && input.down('KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space')) start(false);
    if (guided) {
      const target=Math.min(route.speedLimit(progress),Math.sqrt(6*(route.length-progress)));
      const speed=THREE.MathUtils.clamp(target,car.v-dt*4,car.v+dt*3);
      const next=point(progress+speed*dt);
      blocked=!ground.readyAt(next.x,next.y);
      if (blocked) car.v=0;
      else {
        if (car.wheels) car.wheelDistance+=next.s-progress;
        progress=next.s;
        pose(next,progress===route.length?0:speed);
      }
    } else {
      const [east,north]=position();
      const [dx,dy]=along(car.heading,(car.v<0?-1:1)*(3+dt*Math.abs(car.v)));
      blocked=!ground.readyAt(east+dx,north+dy);
      car.update(dt,input);
      progress=route.project(...position()).s;
    }
    elapsed+=dt;
    stream.update(...position(),along(car.heading,blocked && guided?12:car.v));
  }
  function frame(now) {
    if (closed) return;
    raf=requestAnimationFrame(frame);
    if (document.hidden) return;
    // The selection screen has no simulation. Show incoming layers without
    // continuously redrawing identical frames on passively cooled laptops.
    if (!started && !resetting && now-lastIdle<500) return;
    lastIdle=now;
    let delta=pacer.sample(now);
    if (delta===null) return;
    if (resetting) {
      const state=stream.snapshot();
      el('retry').hidden=!Object.keys(state.errors).length;
      if (!state.ready || physics()==='loading') {
        el('notice').hidden=false;
        el('notice').textContent=el('retry').hidden?'Preparando sector…':'No se pudo cargar el sector';
        return;
      }
      el('notice').hidden=true;
      pose(point(progress),0);
      resetting=false;
      car.mesh.visible=true;
      el('play').disabled=el('guide').disabled=el('csv').disabled=false;
      if (!started) el('intro').textContent='2,15 km por Montevideo · Manejá el SUV o seguí el recorrido automático para medir los cruces de sector.';
      delta=0;
    }
    const dt=Math.min(.05,delta);
    if (started) drive(dt);
    const state=stream.snapshot();
    metrics.sample(started?delta:0,state,{blocked});
    draw(dt,state);
    if (test) {
      cancelAnimationFrame(raf);
      window.corridor={snapshot,go,point,close,csv:()=>metrics.csv(),length:route.length};
    }
  }

  el('play').onclick=()=>start(false);
  el('guide').onclick=()=>start(!guided);
  el('retry').onclick=()=>stream.retry();
  el('csv').onclick=()=>hud.exportCSV(metrics.csv());
  addEventListener('keydown',e=>{
    if(e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code==='F3') {e.preventDefault();el('toggle').click();}
    if (e.code==='KeyG') start(!guided);
    if (e.code==='KeyR' && started) reset(progress>=route.length-3?0:progress);
  });
  document.addEventListener('visibilitychange',()=>pacer.reset());
  reset(0);
  await pilot;
  raf=requestAnimationFrame(frame);
}

boot().catch(error=>{
  console.error(error);
  el('intro').textContent='No pudimos iniciar el recorrido. Revisá tu conexión y volvé a intentar.';
  el('retry').hidden=false;
  el('retry').onclick=()=>location.reload();
});
