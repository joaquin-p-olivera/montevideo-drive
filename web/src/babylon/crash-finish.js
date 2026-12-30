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
  let doorD: f32 = mix(uniforms.damageFrame.x,uniforms.damageFrame.y,rightD);
`;
export const scars = {
  lens:
    panel +
    `
    let liveD: f32 = 1.-step(.58,endD);
    finalColor=vec4f(mix(vec3f(.036,.041,.048)*facets,finalColor.rgb*reflector,liveD),finalColor.a);
  `,
  paint:
    panel +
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
    let scrapeD: f32 = (metalD*(.25+.63*brokenD)+.12*speck)*dentD*filmFilter*sideScuff;
    finalColor=vec4f(mix(finalColor.rgb,vec3f(.54,.53,.5)*(.39+.58*uniforms.carFilm.w),scrapeD),finalColor.a);
    }
  `,
  glass:
    panel +
    `
    let sideD: f32 = smoothstep(.55,.69,abs(coachP.z));
    let crackD: f32 = smoothstep(.32,.92,mix(endD,doorD,sideD));
    if(crackD>0.) {
    let uvD: vec2f = vec2f(mix(abs(coachP.z)-.35,coachP.x-.16,sideD),coachP.y-.99+.13*coachP.x);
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
