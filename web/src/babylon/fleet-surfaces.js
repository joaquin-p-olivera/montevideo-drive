import { roadFilm } from './road-film.js';
import { Material } from '@babylonjs/core';
import { CityMaterial } from './city-material.js';

// Sample in vehicle metres, before applying the traffic instance transform.
// The Torino shares its body atlas with its seats, wheels and dashboard.
// Restrict skirts and reflections to the outer skin of that atlas.
export class FleetSurface extends CityMaterial {
  constructor(material, { bus = false, glass = false, torino = false } = {}) {
    super(material, 'Fleet surface', 179, {}, true, true);
    this.bus = bus;
    this.torino = torino;
    this.glass = glass;
  }

  getClassName() {
    return 'FleetSurface';
  }

  getUniforms() {
    return { ubo: [{ name: 'fleetSky', size: 3, type: 'vec3' }] };
  }

  bindForSubMesh(buffer, scene) {
    // The interior view lowers the pane alpha. Keep the driver's view clear.
    buffer.updateFloat3('fleetSky', scene.environmentIntensity, this._material.alpha, roadFilm(scene).water);
  }

  chunks(stage) {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'varying fleetPos: vec3f;',
        CUSTOM_VERTEX_MAIN_END: 'vertexOutputs.fleetPos=vertexInputs.position;',
      };

    const exterior =
      this.bus && !this.glass
        ? 'max(smoothstep(1.08,1.18,abs(skin.z)),smoothstep(5.3,5.72,abs(skin.x)))'
        : '1.';
    // The imported Torino has asymmetric overhangs. The procedural buses
    // have centred axles and already bake sill occlusion into finishPaint.
    const hub = this.torino ? 'abs(skin.x-.81)-2.845' : this.bus ? 'abs(skin.x)-3.02' : 'abs(skin.x)-1.32';
    const belt = this.torino
      ? `
        let sidePanel: f32 = smoothstep(1.19,1.23,abs(skin.z))*(1.-smoothstep(4.7,5.3,abs(skin.x)));
        let lip: f32 = 1.-smoothstep(.015,.138,abs(skin.y-1.837));
        let hem: f32 = 1.-smoothstep(.005,.038,abs(skin.y-1.289));
        surfaceAlbedo *= 1.-sidePanel*(.29*lip+.14*hem);
    `
      : '';
    const film = this.glass
      ? `
        let shadeBand: f32 = smoothstep(${this.bus ? '2.27,2.75' : '1.07,1.4'},skin.y);
        surfaceAlbedo *= 1.-.56*shadeBand;
      `
      : `
        let skirt: f32 = 1.-smoothstep(${this.bus ? '.32,1.35' : '.12,.72'},skin.y);
        let archDist: f32 = length(vec2f(${hub},skin.y-${this.bus ? '.51' : '.32'}));
        let archFilm: f32 = 1.-smoothstep(${this.bus ? '.49,.85' : '.33,.54'},archDist);
        let soil: f32 = skinMask*(.39*skirt+.32*archFilm);
        surfaceAlbedo = mix(surfaceAlbedo,vec3f(.048,.039,.032),soil);
      `;
    // Low-frequency sky/ground contrast under the local building reflections.
    // The same calculation works for moving, stationary and instanced vehicles.
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying fleetPos: vec3f;',
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        let skin: vec3f = fragmentInputs.fleetPos;
        let skinMask: f32 = ${exterior};
        ${film}
        ${belt}
        surfaceAlbedo*=1.-.15*skinMask*uniforms.fleetSky.z;
      `,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
        #ifdef REFLECTION
        let fleetRay: vec3f = reflect(-viewDirectionW,normalW);
        let edgeLight: f32 = 1.-clamp(abs(dot(viewDirectionW,normalW)),0.,1.);
        let skyward: f32 = smoothstep(-.12,.32,fleetRay.y);
        let outside: f32 = skinMask*smoothstep(.15,.55,uniforms.fleetSky.y);
        let horizonTint: vec3f = mix(vec3f(.048,.043,.038),vec3f(.26,.39,.56),skyward);
        let coatGain: f32 = ${this.glass ? '.30+.42*pow(edgeLight,4.)' : '.058+.21*pow(edgeLight,4.)'};
        finalRadianceScaled = finalRadianceScaled*(1.-outside*.33*(1.-skyward))+
          outside*(coatGain+.16*uniforms.fleetSky.z)*horizonTint*uniforms.fleetSky.x;
        #endif
      `,
    };
  }
}

export function passengerGlass(mat) {
  // Passenger GLBs wind their outward panes counterclockwise.
  mat.sideOrientation = Material.CounterClockWiseSideOrientation;
  mat.backFaceCulling = true;
  mat.twoSidedLighting = false;
  mat.needDepthPrePass = true;
  mat.useRadianceOverAlpha = true;
  mat.metallic = 0.32;
  mat.environmentIntensity = 1.17;
  mat.roughness = 0.125;
  mat.clearCoat.isEnabled = true;
  mat.clearCoat.intensity = 0.83;
  mat.clearCoat.roughness = 0.095;
  new FleetSurface(mat, { glass: true });
}
