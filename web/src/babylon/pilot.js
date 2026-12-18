import {createDrive} from './drive.js';
import {createActors} from './actors.js';
import {rig,visibility} from './blocks.js';
import {district} from './district.js';
import {neighborhood} from './neighborhood.js';
import {babylon} from './engine.js';

export async function buceo(canvas,settings){
  const pilot={integral:!!settings.integral,createRig:rig,createActors,visibility,neighborhood};
  const data=await district(true,pilot);
  const drive=pilot.drive=createDrive(pilot.city,pilot.ground,pilot.start,pilot.integral);
  let clock=0,level=1,population;
  pilot.update=(dt)=>{
    clock+=dt;
    const player=drive.state();
    pilot.actors.update(dt,player,level,population);
    if(pilot.rig.place(player,clock,level)){
      const center=pilot.rig.center;
      pilot.view.select(center,level);
      // Follow the vehicle with a quantized light origin.
      const {position,direction}=pilot.light;
      position.copyFrom(direction).scaleInPlace(-105);
      position.x+=Math.round(center.x);
      position.z+=Math.round(center.z);
      position.y+=Math.round(center.y);
    }
    pilot.sky?.update(player,clock);
  };
  const engine=await babylon(canvas,data,settings.ssr,{...settings,enhanced:true});
  engine.wet(settings.wet);
  const triangles=data.groups.reduce((n,g)=>n+g.indices.length/3,0);
  const stats=()=>({...engine.stats(),level,triangles,player:drive.state(),clock,
    ...pilot.view.stats(),...pilot.rig.stats(),...pilot.actors.stats(),facades:pilot.facades});
  const reset=(load=level,counts)=>{
    population=counts;
    level=load;
    clock=0;
    drive.reset();
    pilot.actors.reset();
    pilot.update(0);
  };
  function step(dt,keys){
    drive.step(dt,keys);
    pilot.update(dt);
  }
  return {engine,drive,stats,reset,step};
}
