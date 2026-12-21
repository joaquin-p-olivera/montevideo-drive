import {buildBalconies} from '../world.js';
import {verdiWalls} from '../solano.js';
import {retainingWalls} from '../retaining.js';

// Only flatten the survey's identity groups. Keep the shared unit-box
// instance transforms, including the recessed return of Rambla 1008.
export function balconyLayers(city,details){
  const root=buildBalconies(city,verdiWalls(details));
  const parts=[];
  root.traverse(mesh=>{
    if(!mesh.isInstancedMesh)return;
    if(mesh.material.transparent)mesh.userData.surface='balcony-rail';
    else if(mesh.material.roughness<.2)mesh.userData.surface='window';
    parts.push(mesh);
  });
  return parts;
}

export function buildingLayers(city,ground,details){
  const balconies=balconyLayers(city,details);
  const walls=retainingWalls(city,ground)??[];
  const corner=balconies.filter(m=>m.parent.name==='Rambla 1008');
  return {
    parts:[...balconies,...walls],
    stats:{
      balconySlabs:balconies[0].count,
      cornerElements:corner.reduce((n,m)=>n+m.count,0),
      retainingSegments:walls[0]?.count??0,
    }
  };
}
