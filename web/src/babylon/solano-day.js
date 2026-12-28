// A fixed daylight study, rendered straight into Babylon's multisampled
// swap chain. No history buffer, geometry pre-pass or full-screen filters.
import { HemisphericLight, Vector3 } from '@babylonjs/core';
import { AtmosphericSky } from './atmospheric-sky.js';
import { indirect } from './bounce.js';
import { centerSun } from './film.js';
import { solar } from './solar.js';

export function solanoDay(scene, camera, light, shadow, materials, pilot) {
  const sun = solar(12);
  const sky = materials.get('sky');
  const map = new AtmosphericSky(sky, true);
  map.sun = sun;
  map.storm = 0;
  const dome = scene.getMeshByName('sky');
  scene.onBeforeRenderObservable.add(() => dome.position.copyFrom(camera.position));

  // Keep the direction and origin of the reference sun. Concentrate
  // shadow texels on the intersection rather than distant roofs.
  light.direction.set(...sun.direction);
  light.shadowFrustumSize = 54;
  centerSun(light, pilot.rig.shadowFocus, pilot.shadowResolution);
  light.intensity = sun.sun * 1.24;
  light.diffuse.set(1, 0.91, 0.77);
  shadow.setDarkness(0.035);
  const fill = new HemisphericLight('Rivera skylight', new Vector3(0.1, 1, -0.25), scene);
  fill.diffuse.set(0.61, 0.79, 1);
  fill.groundColor.set(0.57, 0.406, 0.29);
  fill.specular.set(0, 0, 0);
  fill.intensity = 0.42;
  scene.environmentIntensity = 0.78;
  indirect(scene, pilot, materials).set(false, true, sun.hour);
  scene.fogColor.set(0.6, 0.68, 0.75);
  scene.fogDensity = 0.0031;
  const image = scene.imageProcessingConfiguration;
  image.exposure = 1.12;
  image.contrast = 1.13;
  pilot.hero.night(false);
  return {
    update(_player, time) {
      sky.albedoTexture.uOffset = (time * 0.00021) % 1;
    },
    hour: () => false,
  };
}
