import { transferPass } from './transfer.js';
import { vegetation } from './foliage.js';
import * as THREE from 'three';
import { displayBays, installDisplay } from './display.js';
import { surfaces } from './surfaces.js';

export async function riveraLab(scene, params, look = {}) {
  const explicit = params.has('riveraLab');
  const flags = new Set((params.get('riveraLab') || '').split(',').filter(Boolean));
  const active = (name) => flags.has('all') || flags.has(name);
  const privateRun =
    params.has('riveraLocal') && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const photo = (name) =>
    privateRun ? new THREE.TextureLoader().loadAsync('./private/' + name + '.png') : null;
  const glazing = scene.getObjectByName('Solano shop glazing');
  // Other sectors may have no Solano windows. Only promote the surveyed
  // display when this export still has the exact six measured bays.
  if (
    !explicit &&
    look.shops &&
    displayBays(glazing?.userData.shopOpenings || []).filter(Boolean).length === 6
  ) {
    flags.add('glass');
    flags.add('pbr');
  }
  if (!explicit && look.trees) flags.add('trees');
  if (active('glass')) installDisplay(glazing, await photo('display'));
  if (active('pbr')) surfaces(scene, glazing);
  if (active('trees')) vegetation(scene, await photo('branch'), !explicit);
  const gi = active('gi') && params.get('ssgi') !== '0';
  const ssr = active('ssr') && params.get('ssr') !== '0';
  document.documentElement.dataset.riveraLab = [...flags].join(',');
  if (gi || ssr)
    return (composer, light, ground, wet) => {
      composer.addPass(transferPass(light, ground, wet, gi, ssr));
    };
}
