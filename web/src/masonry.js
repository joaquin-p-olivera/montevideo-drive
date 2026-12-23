import { roadUniforms } from './road-uniforms.js';

// All wall families share the sRGB aggregate scan already used on curbs.
// The scan is optional for previews, region tools and lower tiers.
let aggregateScan;
export function useMineralScan(texture) {
  aggregateScan = texture;
}

// Same wet/dry state as the street. No
// screen coordinates or animated noise that would crawl on a parked drone.
export function masonryWeather(shader) {
  shader.uniforms.wallWet = roadUniforms.uWet;
  if (aggregateScan) {
    shader.uniforms.mineralScan = { value: aggregateScan };
    shader.fragmentShader =
      /* glsl */ `
      #define MINERAL_SCAN
      uniform sampler2D mineralScan;
      // Average Rec.709 linear luminance of Gravel Concrete is .24550.
      // Separate exposed aggregate and painted skim coat. Keep the tint
      // from the local survey and the metre pitch across window openings.
      vec2 mineralGrain(vec2 m, float distanceM) {
        vec2 uv=m/2.1;
        vec2 wide=mat2(.48,.14,-.14,.48)*uv+vec2(.16,.31);
        vec3 fine=texture2D(mineralScan,uv).rgb;
        vec3 coarse=texture2D(mineralScan,wide).rgb;
        vec3 l=vec3(.2126,.7152,.0722);
        return clamp((vec2(dot(fine,l),dot(coarse,l))-.24550)*4.0733,-.61,.62)
                *(1.-smoothstep(20.,77.,distanceM));
      }
      float mineralCoat(inout vec3 base,vec2 grain,float exposed,float heightM) {
        float scuff=(1.-smoothstep(.04,.54,heightM))*smoothstep(.04,.45,-grain.y);
        float pores=smoothstep(.16,.5,-grain.x+.21*grain.y);
        float variation=dot(grain,mix(vec2(.28,.21),vec2(.75,.29),exposed));
        base*=1.+variation-vec3(.13,.15,.17)*pores-vec3(.24,.29,.34)*scuff;
        return .095*pores+.052*grain.y-.028*grain.x;
      }
    ` + shader.fragmentShader;
  }
  shader.fragmentShader =
    /* glsl */ `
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
    // brick_wall_02 is an sRGB texture. Three already samples it in
    // linear light. Divide by the measured linear mean of the scan so
    // its firing pattern can be reused with each front's own base tint.
    vec3 firedBrick(vec3 base,vec3 scan) {
      vec3 gain=clamp(scan/vec3(.38921,.30560,.20833),.17,2.7);
      float lime=smoothstep(.39,.59,scan.g)*smoothstep(.22,.40,scan.b);
      vec3 clay=mix(base,vec3(dot(base,vec3(.2126,.7152,.0722))),.14)*mix(vec3(1.),gain,.84);
      // Preserve recessed, pale mortar while deepening the darker
      // fired edges. Both masks follow the scan, including half bricks.
      float fired=1.-smoothstep(.13,.31,scan.r);
      clay*=mix(vec3(1.),vec3(.82,.69,.62),fired);
      vec3 joint=mix(vec3(.27,.235,.195),vec3(.48,.44,.39),lime);
      return mix(clay,joint,.68*lime);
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
      // Mineral bloom follows the evaporating edge of the same damp
      // front. Broken patches rather than a continuous painted band.
      float salts=closeWall*wick*smoothstep(.38,.77,seam)*(1.-wallWet);
      albedo=mix(albedo,vec3(.53,.495,.42),.32*salts*porosity);
      albedo*=1.-vec3(.39,.42,.45)*saturation;
      return saturation;
    }
  ` + shader.fragmentShader;
}

// Sloped parcel walls have UV.x in metres and UV.y from footing to cap.
// Retain the municipal colour while separating the sill and runoff zones.
export function boundaryFinish(material) {
  material.defines.USE_UV = '';
  material.onBeforeCompile = (shader) => {
    masonryWeather(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      vec3 atWall=cameraPosition-vViewPosition*mat3(viewMatrix);
      float speckle=wallPatchAt(vec2(vUv.x*28.,vUv.y*24.))-.5;
      float face=1.-abs((normalize(vNormal)*mat3(viewMatrix)).y);
      float streak=wallPatchAt(vec2(vUv.x*3.4,vUv.y*.67));
      float run=smoothstep(.54,.92,streak)*smoothstep(.04,1.,vUv.y);
      float top=smoothstep(.89,.98,vUv.y);
      float local=1.-smoothstep(8.,32.,length(vViewPosition));
      float wetness=dampFinish(diffuseColor.rgb,atWall,mix(1.,vUv.y,face),.84);
      diffuseColor.rgb*=1.+.27*local*speckle+face*(.1*top-.32*run-.23*(1.-smoothstep(0.,.45,vUv.y)));
      roughnessFactor=clamp(.83+.13*local*speckle-.25*wetness,.47,1.);
    `
    );
  };
  return material;
}
