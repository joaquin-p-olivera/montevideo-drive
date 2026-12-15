import * as THREE from 'three';

// Keep the main colour, depth and close shadows live. The far map spans
// 340 m, so a small change of its centre can wait for the next refresh.
// Mirror projections must stay paired with the texture that generated them.
export class UltraUpdates {
  constructor() {
    this.view=new THREE.Matrix4();
    this.projection=new THREE.Matrix4();
    this.farCenter=new THREE.Vector3();
    this.farAge=this.wetAge=this.glassAge=0;
    this.reset();
  }

  reset() {
    this.ready=false;
  }

  update(camera, environment, center, dt) {
    const reset=!this.ready || this.environment!==environment ||
      !this.projection.equals(camera.projectionMatrix);
    const moved=reset || !this.view.equals(camera.matrixWorldInverse);
    this.ready=true;
    this.environment=environment;
    this.view.copy(camera.matrixWorldInverse);
    this.projection.copy(camera.projectionMatrix);

    this.farAge+=dt;
    this.wetAge+=dt;
    this.glassAge+=dt;
    this.far=reset || this.farAge>=.08 || this.farCenter.distanceToSquared(center)>16;
    if (this.far) {
      this.farAge=0;
      this.farCenter.copy(center);
    }
    // The street mirror includes traffic. Refresh it between far-shadow
    // updates at rest. The shop layer only includes buildings, sky and streets.
    // Both mirrors run before shadows, so refresh again after a lighting cut.
    this.wet=moved || this.prime || this.wetAge>=.08 || (!this.far && this.wetAge>=.04);
    this.glass=moved || this.prime || this.glassAge>=.5;
    if (this.wet) this.wetAge=0;
    if (this.glass) this.glassAge=0;
    this.prime=reset;
  }
}
