import { airPass, printPass } from './air.js';
import { transferPass } from '../rivera-lab/transfer.js';
import { treeStudy } from './trees.js';
import { materialStudy } from './materials.js';

export async function prepare(context) {
  const {ground,params,night}=context;
  const base=params.get('baseline')==='1';
  const skip=new Set((params.get('omit') || '').split(','));
  const enabled=name=>!base && !skip.has(name);
  if(enabled('materials')) await materialStudy(context);
  if(enabled('trees')) await treeStudy(context);
  document.documentElement.dataset.sceneStudy=base?'base':'head';
  return {
    lighting({composer,light,gtao,wet}){
      if(!light || base) return;
      if(enabled('contact')) gtao.blendIntensity=.95;
      if(!params.has('riveraLab') && (enabled('gi') || enabled('ssr')))
        composer.addPass(transferPass(light,ground,wet,enabled('gi'),enabled('ssr')));
      if(enabled('air') || enabled('contact') || enabled('sun'))
        composer.insertPass(airPass(composer,light,ground,enabled),1);
    },
    finish(composer){
      if(enabled('print')) composer.addPass(printPass(night));
    },
    sun(a){
      if(!enabled('sun')) return;
      const weight=(1-a.night)*a.climate.sun;
      a.sun.intensity*=1+.46*weight;
      a.sun.color.g*=1-.055*weight;
      a.sun.color.b*=1-.132*weight;
      a.hemi.intensity*=1-.24*weight;
      a.sun.shadow.radius+=.82*weight;
      a.baseExposure*=1-.095*weight;
    },
    start(drone,camera,testFrame){
      const pose=[-118.095,183.557,1.70,-104.757,187.815,1.70];
      const [x,y,h,lx,ly,lh]=pose;
      drone.place(x,y,ground.heightAt(x,y)+h,lx,ly,ground.heightAt(lx,ly)+lh);
      if(testFrame){
        window.sceneFrame=(x,y,h,lx,ly,lh)=>{
          drone.place(x,y,ground.heightAt(x,y)+h,lx,ly,ground.heightAt(lx,ly)+lh);
          testFrame(.1);
        };
        window.sceneCamera=()=>[camera.position.toArray(),camera.quaternion.toArray()];
        return;
      }
      const button=document.createElement('button');
      button.style.cssText='position:fixed;bottom:18px;left:18px;z-index:5;padding:12px;background:#142432;color:white;border:1px solid #a4bdd4;border-radius:8px';
      button.textContent=base?'Ultra original · Ver ensayo':'Ensayo Rivera · Ver original';
      button.onclick=()=>{
        const url=new URL(location.href);
        url.searchParams.set('baseline',base?'0':'1');
        location.assign(url);
      };
      document.body.append(button);
    }
  };
}
