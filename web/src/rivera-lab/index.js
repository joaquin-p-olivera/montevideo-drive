import { transferPass } from './transfer.js';
import { vegetation } from './foliage.js';
import * as THREE from 'three';
import { installDisplay } from './display.js';
import { surfaces } from './surfaces.js';

export async function riveraLab(scene,params) {
  const flags=new Set(params.get('riveraLab').split(','));
  const active=name=>flags.has('all') || flags.has(name);
  const privateRun=params.has('riveraLocal') && ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const photo=name=>privateRun ? new THREE.TextureLoader().loadAsync('./private/'+name+'.png') : null;
  const glazing=scene.getObjectByName('Solano shop glazing');
  if(active('glass')) installDisplay(glazing,await photo('display'));
  if(active('pbr')) surfaces(scene,glazing);
  if(active('trees')) vegetation(scene,await photo('branch'));
  const gi=active('gi') && params.get('ssgi')!=='0';
  const ssr=active('ssr') && params.get('ssr')!=='0';
  document.documentElement.dataset.riveraLab=[...flags].join(',');
  if(gi || ssr) return (composer,light,ground,wet)=>{
    composer.addPass(transferPass(light,ground,wet,gi,ssr));
  };
}
