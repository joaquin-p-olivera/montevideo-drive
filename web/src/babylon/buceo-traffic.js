// Seeding is specific to the full-map experiment. Following, turns, lights,
// collision response and wheel poses stay in the game's Traffic controller.
import {Traffic} from '../traffic.js';
import {MovingFleet,CAR_COLORS} from '../cars.js';

import {profiles} from './profiles.js';

export const vehiclesByLoad=profiles.map(p=>p.cars);
export const peopleByLoad=profiles.map(p=>p.people);

export function buceoTraffic(network,models,signals,ground){
  // Traffic normally caps the population at one car per usable direction.
  // Larger scenes need multiple longitudinal slots on the longer roads.
  const traffic=new Traffic(network,models,signals,0,ground,[],false);
  const candidates=[], corridor=[];
  let seed=108;
  const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
  for(const {edge,forward} of traffic.graph.routes){
    const {length,rules,a,b}=edge;
    if(length<26)continue;
    const name=rules.name||'';
    const near=(node,x,y)=>Math.hypot(node.x-x,node.y-y)<1;
    const start=near(a,-97.92,201.6),end=near(b,-97.92,201.6);
    const verdi=near(a,-34.42,116.59);
    // Stagger initial arrivals near the start and the turn on Solano.
    // The filmed run and free driving use identical active contacts.
    if(start||end||verdi||near(b,-34.42,116.59)){
      let along=.5;
      if(name==='AV GRAL RIVERA')along=forward ? .69 : .18;
      else if(start && b.y<a.y)along=forward ? .90 : .29;
      else if(verdi && !forward)along=name==='VERDI' ? .21 : .75;
      corridor.push({edge,forward,s:along*length});
      continue;
    }
    // Stagger starts away from junctions. Visiting each direction before
    // adding cars to an occupied lane spreads even the smallest population.
    const slots=Math.max(1,Math.floor((length-10)/22));
    const center=Math.floor(slots/2);
    for(let k=0;k<slots;k++){
      const station=(center+k)%slots;
      const s=5+(station+.5)*(length-10)/slots;
      candidates.push({edge,forward,s,rank:k+random()});
    }
  }
  candidates.sort((a,b)=>a.rank-b.rank);
  const names=Object.keys(models).sort();
  // Reserve a few extra separated starts if a free-roaming player occupies
  // a candidate when the density changes.
  const capacity=Math.max(...vehiclesByLoad)+5;
  traffic.cars=corridor.concat(candidates).slice(0,capacity).map(({edge,forward,s},i)=>({
    edge,forward,s,model:names[i%names.length],v:edge.speed,heading:null,
  }));
  if(traffic.cars.length<capacity)throw Error('Insufficient directed lane capacity in Buceo');
  for(const name of names){
    const mine=traffic.cars.filter(c=>c.model===name);
    const fleet=new MovingFleet(models[name],mine.map((_,k)=>CAR_COLORS[(k*3+name.length)%CAR_COLORS.length]));
    traffic.fleets.set(name,fleet);
    mine.forEach((car,slot)=>Object.assign(car,{fleet,slot}));
  }
  traffic.leaders=new Int32Array(capacity);
  traffic.positions=new Float64Array(capacity);
  traffic.speeds=new Float64Array(capacity);
  return traffic;
}
