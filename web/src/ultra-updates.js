import * as THREE from 'three';

// Keep the main colour, depth and close shadows live. The far map spans
// 340 m, so a small change of its centre can wait for the next refresh.
// Mirror projections must stay paired with the texture that generated them.
export class UltraUpdates {
  constructor() {
    this.view=new THREE.Matrix4();
    this.projection=new THREE.Matrix4();
    this.farCenter=new THREE.Vector3();
    this.farEye=new THREE.Vector3();
    this.farAge=this.wetAge=this.glassAge=0;
    this.reset();
  }

  reset() {
    this.ready=false;
  }

  update(camera, environment, center, dt, pressure=false) {
    const reset=!this.ready || this.environment!==environment ||
      !this.projection.equals(camera.projectionMatrix);
    const moved=reset || !this.view.equals(camera.matrixWorldInverse);
    // The third view row is the camera's backward axis. Translation alone
    // (including fast drone flight) never qualifies for the pan allowance.
    const old=this.view.elements, next=camera.matrixWorldInverse.elements;
    const turning=old[2]!==next[2] || old[6]!==next[6] || old[10]!==next[10];
    this.ready=true;
    this.environment=environment;
    this.view.copy(camera.matrixWorldInverse);
    this.projection.copy(camera.projectionMatrix);

    this.farAge+=dt;
    this.wetAge+=dt;
    this.glassAge+=dt;
    // The target leads the eye by 60 m. Even a stationary yaw of four
    // degrees displaces it by >4 m. Reuse the world-space projection on
    // turns for up to 8 m (under 2.4% of the map), keeping the same 4 m
    // eye limit. Refresh on settling past 4 m. With live close shadows
    // and sustained pressure, allow 40 ms more reuse only while moving.
    const limit=turning ? 8 : 4;
    const maxAge=pressure && moved ? .12 : .08;
    this.far=reset || this.farAge>=maxAge || this.farEye.distanceToSquared(camera.position)>16 ||
      this.farCenter.distanceToSquared(center)>limit*limit;
    if (this.far) {
      this.farAge=0;
      this.farCenter.copy(center);
      this.farEye.copy(camera.position);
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
