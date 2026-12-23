import { CityMaterial } from './city-material.js';

// Use the same grey backing as the WebGL road signs. Street names are
// separate box meshes with intentionally legible lettering on both sides.
export class SignBack extends CityMaterial {
  constructor(material) {
    super(material, 'Sign backing', 182, {}, true, true);
  }
  getClassName() {
    return 'BuceoSignBack';
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: 'if(!fragmentInputs.frontFacing){surfaceAlbedo=vec3f(.31,.33,.34);}',
    };
  }
}
