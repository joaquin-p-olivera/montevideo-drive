import { roadUniforms } from './rain.js';

// Same wet/dry state as the street. No additional texture units, and no
// screen coordinates or animated noise that would crawl on a parked drone.
export function masonryWeather(shader) {
  shader.uniforms.wallWet=roadUniforms.uWet;
  shader.fragmentShader=/* glsl */`
    uniform float wallWet;
    float wallHash(vec2 cell) {
      vec3 p=fract(cell.xyx*vec3(.1031,.11369,.13787));
      p+=dot(p,p.yzx+19.19);
      return fract((p.x+p.y)*p.z);
    }
    float wallPatchAt(vec2 p) {
      vec2 q=floor(p), f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(wallHash(q),wallHash(q+vec2(1.,0.)),f.x),
                 mix(wallHash(q+vec2(0.,1.)),wallHash(q+1.),f.x),f.y);
    }
    // Height above the facade datum, in metres. Capillary moisture on
    // porous surfaces persists near grade. Rain extends unevenly up the wall.
    float dampFinish(inout vec3 albedo, vec3 point, float h, float porosity) {
      float closeWall=1.-smoothstep(28.,84.,distance(point,cameraPosition));
      if(closeWall<=0.) return 0.;
      float patchiness=wallPatchAt(.42*point.xz+point.y*vec2(.087,-.15));
      float seam=wallPatchAt(3.7*point.xz+point.y*vec2(.18,.31));
      float level=.04+.42*patchiness+.12*seam;
      float foot=1.-smoothstep(level*.45,level+.22,h);
      float wick=1.-smoothstep(.015,.09,abs(h-level));
      float saturation=closeWall*porosity*(.21*foot+wallWet*
        (.12+.29*patchiness+.20*seam+.24*foot));
      albedo*=1.+closeWall*(.16*(patchiness-.5)+.09*wick*(1.-wallWet));
      albedo*=1.-vec3(.39,.42,.45)*saturation;
      return saturation;
    }
  `+shader.fragmentShader;
}
