// The body and lenses share the six permanent zones. Wheel instances use
// their hub in the road frame, so a puncture stays down as the rim turns.
export const flatten = `
  let hubDelta: vec2f = finalWorld[3].xz-uniforms.damageFrame.xy;
  let hubFront: f32 = step(0.,dot(hubDelta,uniforms.damageFrame.zw));
  let hubRight: f32 = step(0.,dot(hubDelta,vec2f(-uniforms.damageFrame.w,uniforms.damageFrame.z)));
  let lossPair: vec2f = mix(uniforms.damageCorners.zw,uniforms.damageCorners.xy,hubFront);
  let flatTyre: f32 = mix(lossPair.x,lossPair.y,hubRight);
  let squeeze: f32 = smoothstep(.224,.319,finalWorld[3].y-worldPos.y)*flatTyre;
  worldPos=worldPos+vec4f(.026*squeeze*sign(vertexInputs.position.z)*finalWorld[2].xyz+vec3f(0.,.043*squeeze,0.),0.);
`;
const panel = `
  let rightD: f32 = step(0.,coachP.z);
  let endsD: vec2f = mix(uniforms.damageCorners.zw,uniforms.damageCorners.xy,step(0.,coachP.x));
  let endD: f32 = mix(endsD.x,endsD.y,rightD);
`;
const sidePanel =
  panel +
  `
  let marksD: vec2f = mix(uniforms.damageFrame.xy,uniforms.damageFrame.zw,rightD);
  let weightsD: vec2f = mix(uniforms.doorStrength.xy,uniforms.doorStrength.zw,rightD);
  let deltaD: vec2f = abs(vec2f(coachP.x)-marksD);
  let rearD: f32 = weightsD.x*(1.-smoothstep(.08,.64,deltaD.x));
  let frontD: f32 = weightsD.y*(1.-smoothstep(.08,.64,deltaD.y));
  let doorD: f32 = max(rearD,frontD);
  let markD: f32 = mix(marksD.x,marksD.y,step(rearD,frontD));
`;
// Kill the bulb in linear space, before the PBR pass adds reflections.
// A broken lens still reflects the sky and retains its baked colour atlas.
export const lampPower = `
  let powerPair: vec2f = mix(uniforms.damageCorners.zw,uniforms.damageCorners.xy,step(0.,coachP.x));
  let bulbDamage: f32 = mix(powerPair.x,powerPair.y,step(0.,coachP.z));
  finalEmissive *= 1.-step(.58,bulbDamage);
`;

export const scars = {
  lens:
    panel +
    `
    let uvLens: vec2f = vec2f(abs(coachP.z)+.32*abs(coachP.x),coachP.y);
    let cellLens: vec2f = fract(uvLens*vec2f(6.,8.)+vec2f(.1,.37))-.5;
    let radiusLens: f32 = length(cellLens);
    let angleLens: f32 = atan2(cellLens.y,cellLens.x+.0001);
    let starLens: f32 = abs(sin(angleLens*4.+sin(7.*angleLens)*.48+radiusLens*2.));
    let nickLens: f32 = (1.-smoothstep(.005,.036,radiusLens*starLens))*(1.-smoothstep(.22,.56,radiusLens));
    let cracks: f32 = nickLens*smoothstep(.18,.63,endD);
    let brokenCell: f32 = smoothstep(.05,.32,sin(65.*uvLens.x+17.*uvLens.y)+.62*sin(103.*uvLens.y-32.*uvLens.x));
    let missing: f32 = brokenCell*smoothstep(.63,.96,endD)*(1.-smoothstep(.26,.51,radiusLens));
    let silverLens: vec3f = vec3f(.59,.66,.71)*(.58+.32*uniforms.carFilm.w);
    let lensColor: vec3f = finalColor.rgb*reflector*(1.-.46*step(.58,endD));
    let exposed: vec3f = mix(lensColor,vec3f(.023,.029,.04)*facets,.78*missing);
    finalColor=vec4f(mix(exposed,silverLens,cracks*(.57-.37*missing)),finalColor.a);
  `,
  paint:
    sidePanel +
    `
    if(max(doorD,endD)>0.) {
    let edgeD: f32 = smoothstep(.93,1.74,abs(coachP.x));
    let dentD: f32 = mix(doorD,endD,edgeD);
    let alongD: f32 = coachP.x+.65*coachP.z;
    let scratchD: f32 = coachP.y-.52+.026*sin(4.*alongD)+.002*sin(53.*alongD);
    let lineD: f32 = min(abs(scratchD),abs(scratchD-.023+.012*sin(alongD*9.)));
    let metalD: f32 = 1.-smoothstep(.001,.006,lineD);
    let brokenD: f32 = smoothstep(-.48,.6,sin(23.*alongD)+.47*sin(87.*alongD)+.3*sin(210.*alongD));
    let sideScuff: f32 = smoothstep(.25,.65,abs(coachP.z));
    let scrapeD: f32 = (metalD*(.25+.63*brokenD)+.055*speck)*dentD*filmFilter*sideScuff;
    finalColor=vec4f(mix(finalColor.rgb,vec3f(.54,.53,.5)*(.39+.58*uniforms.carFilm.w),scrapeD),finalColor.a);
    }
  `,
  glass:
    sidePanel +
    `
    let sideD: f32 = smoothstep(.55,.69,abs(coachP.z));
    let crackD: f32 = smoothstep(.32,.92,mix(endD,doorD,sideD));
    if(crackD>0.) {
    let uvD: vec2f = vec2f(mix(abs(coachP.z)-.35,coachP.x-markD*.81,sideD),coachP.y-mix(.99-.13*coachP.x,1.06,sideD));
    let radiusD: f32 = length(uvD);
    let arcD: f32 = atan2(uvD.y,uvD.x+.0001);
    let spokeD: f32 = abs(sin(arcD*7.+.9*sin(5.*arcD)+.27*sin(87.*radiusD)));
    let ringD: f32 = abs(fract(radiusD*16.+.14*sin(8.*arcD))-.5);
    let splitD: f32 = min(spokeD*radiusD,ringD*.11);
    let frostD: f32 = (1.-smoothstep(.001,.006,splitD))*(1.-smoothstep(.018,.39,radiusD));
    finalColor=mix(finalColor,vec4f(.72,.79,.84,.98),crackD*frostD);
    }
  `,
};
